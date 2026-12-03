<?php
/**
 * CentauriNET — contact form endpoint
 *
 *   GET  contact.php?action=token   → JSON { token }   (starts the anti-bot timer)
 *   POST contact.php                → JSON for fetch() callers, HTML otherwise
 *
 * Protection layers:
 *   - CSRF token stored in the session, single-use, compared with hash_equals()
 *   - timestamp: the token's issue time must be ≥ min_seconds and ≤ max_token_age ago
 *   - honeypot field "website": if filled, we pretend success and drop the message
 *   - per-session cooldown between messages
 *   - per-IP rate limit (rate_limit_max per rate_limit_window), file-based, in private storage
 *   - strict server-side validation
 *
 * Delivery: authenticated SMTP via PHPMailer (vendored in vendor/phpmailer, no Composer).
 * Errors go to <storage_dir>/logs/contact.log; visitors only ever see a generic message.
 *
 * No-JS fallback: a POST without a valid token gets an HTML page with the
 * message pre-filled and a fresh token, asking the visitor to confirm once.
 */

declare(strict_types=1);

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception as MailException;

require __DIR__ . '/vendor/phpmailer/src/Exception.php';
require __DIR__ . '/vendor/phpmailer/src/PHPMailer.php';
require __DIR__ . '/vendor/phpmailer/src/SMTP.php';

// Never print PHP warnings (paths, hosts) into a response
ini_set('display_errors', '0');

/* ---- Session (hardened cookie) ------------------------------------------- */
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
      || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_set_cookie_params([
    'lifetime' => 0,
    'path'     => '/',
    'secure'   => $https,
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_name('cnet_sid');
session_start();

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');

/* ---- Config ----------------------------------------------------------------- */
$configFile = __DIR__ . '/config.php';
$config = is_file($configFile) ? require $configFile : null;
$cfg = fn(string $k, $default = null) => is_array($config) && array_key_exists($k, $config) ? $config[$k] : $default;
$STORAGE = rtrim((string) $cfg('storage_dir', __DIR__ . '/storage'), '/');

$TOPICS = [
    'partnership' => 'Partnership',
    'careers'     => 'Careers',
    'press'       => 'Press',
    'other'       => 'Other',
];

/* ---- Helpers ----------------------------------------------------------- */
function wants_json(): bool
{
    $accept = $_SERVER['HTTP_ACCEPT'] ?? '';
    $xrw = $_SERVER['HTTP_X_REQUESTED_WITH'] ?? '';
    return str_contains($accept, 'application/json') || $xrw !== '';
}

function issue_token(): string
{
    $token = bin2hex(random_bytes(32));
    $_SESSION['csrf_token'] = $token;
    $_SESSION['csrf_time']  = time();
    return $token;
}

function json_out(int $status, array $data): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function e(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Trim, normalise newlines, drop control characters (keep \n and \t where allowed). */
function clean(string $s, bool $multiline = false): string
{
    $s = str_replace(["\r\n", "\r"], "\n", trim($s));
    $pattern = $multiline ? '/[^\P{C}\n\t]/u' : '/\p{C}/u';
    return (string) preg_replace($pattern, '', $s);
}

function len(string $s): int
{
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}

/** Create a private folder under storage if needed; returns its path or null. */
function storage_path(string $sub): ?string
{
    global $STORAGE;
    $dir = $STORAGE . '/' . $sub;
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return null;
    }
    return is_writable($dir) ? $dir : null;
}

/** Append one line to the private error log (falls back to PHP's error_log). Never echoed. */
function log_error(string $msg): void
{
    $msg = str_replace(["\r", "\n"], ' ', $msg);
    $line = gmdate('Y-m-d\TH:i:s\Z') . ' ' . $msg . "\n";
    $dir = storage_path('logs');
    if ($dir === null || @file_put_contents($dir . '/contact.log', $line, FILE_APPEND | LOCK_EX) === false) {
        error_log('[contact.php] ' . $msg);
    }
}

/** Visitor IP, hashed so raw addresses are never stored on disk. */
function client_key(): string
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    return hash('sha256', 'cnet-rl|' . $ip);
}

/**
 * File-based sliding-window rate limit, one small JSON file per (hashed) IP.
 *   $record = false → only check;  true → check and, if allowed, count this submission.
 * Returns the seconds to wait (0 = allowed). Fails open (allows) if storage is unusable,
 * logging the problem, so a permissions mistake never silently kills the form.
 */
function rate_limit(int $max, int $window, bool $record): int
{
    $dir = storage_path('ratelimit');
    if ($dir === null) {
        log_error('rate limit storage not writable; limit not enforced');
        return 0;
    }
    $now = time();
    $fh = @fopen($dir . '/' . client_key() . '.json', 'c+');
    if (!$fh) {
        log_error('cannot open rate limit file; limit not enforced');
        return 0;
    }
    flock($fh, LOCK_EX);
    $hits = json_decode((string) stream_get_contents($fh), true);
    $hits = array_values(array_filter(is_array($hits) ? $hits : [], fn($t) => is_int($t) && $t > $now - $window));
    $wait = count($hits) >= $max ? max(1, min($hits) + $window - $now) : 0;
    if ($wait === 0 && $record) {
        $hits[] = $now;
    }
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($hits));
    flock($fh, LOCK_UN);
    fclose($fh);

    // Occasional clean-up of counters idle for longer than the window
    if (random_int(1, 50) === 1) {
        foreach (glob($dir . '/*.json') ?: [] as $f) {
            if (@filemtime($f) < $now - $window) @unlink($f);
        }
    }
    return $wait;
}

/** Minimal HTML page in the site's style for the no-JS path. */
function html_page(int $status, string $title, string $bodyHtml): never
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
       . '<meta name="viewport" content="width=device-width, initial-scale=1">'
       . '<meta name="robots" content="noindex">'
       . '<title>' . e($title) . ' — CentauriNET</title>'
       . '<link rel="icon" href="/favicon.svg" type="image/svg+xml">'
       . '<link rel="stylesheet" href="css/tokens.css"><link rel="stylesheet" href="css/base.css">'
       . '<link rel="stylesheet" href="css/layout.css"><link rel="stylesheet" href="css/components.css">'
       . '<link rel="stylesheet" href="css/sections.css">'
       . '</head><body><main class="section section--grid"><div class="container container--narrow">'
       . '<p class="eyebrow">Contact</p><h1 style="font-size:var(--fs-3xl);margin-bottom:var(--space-5)">' . e($title) . '</h1>'
       . $bodyHtml
       . '</div></main></body></html>';
    exit;
}

/** Re-render the form (no-JS) with sanitised values, errors and a fresh token. */
function confirm_page(array $values, array $errors, string $intro, array $topics): never
{
    $token = issue_token();
    $err = fn($k) => isset($errors[$k]) ? '<p class="field__error">' . e($errors[$k]) . '</p>' : '';
    $opts = '';
    foreach ($topics as $k => $label) {
        $sel = ($values['topic'] ?? 'other') === $k ? ' selected' : '';
        $opts .= '<option value="' . e($k) . '"' . $sel . '>' . e($label) . '</option>';
    }
    $html = '<p class="lead" style="margin-bottom:var(--space-6)">' . e($intro) . '</p>'
        . '<form class="contact-form card" action="contact.php" method="post">'
        . '<div class="field"><label for="n">Name *</label><input class="input" id="n" name="name" required maxlength="100" value="' . e($values['name'] ?? '') . '">' . $err('name') . '</div>'
        . '<div class="field"><label for="m">Email *</label><input class="input" id="m" type="email" name="email" required maxlength="190" value="' . e($values['email'] ?? '') . '">' . $err('email') . '</div>'
        . '<div class="field"><label for="o">Organization</label><input class="input" id="o" name="organization" maxlength="150" value="' . e($values['organization'] ?? '') . '">' . $err('organization') . '</div>'
        . '<div class="field"><label for="t">Topic *</label><select class="input" id="t" name="topic">' . $opts . '</select>' . $err('topic') . '</div>'
        . '<div class="field"><label for="x">Message *</label><textarea class="input" id="x" name="message" required maxlength="5000">' . e($values['message'] ?? '') . '</textarea>' . $err('message') . '</div>'
        . '<div class="hp" aria-hidden="true"><label for="w">Website</label><input id="w" name="website" tabindex="-1" autocomplete="off"></div>'
        . '<input type="hidden" name="csrf_token" value="' . e($token) . '">'
        . '<div class="form-foot"><button class="btn btn--primary" type="submit">Transmit message</button>'
        . '<a class="link" href="./#contact">Back to the site</a></div></form>';
    html_page(isset($errors['_csrf']) ? 200 : 422, 'Confirm your message', $html);
}

/* ---- Routing ------------------------------------------------------------- */
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET' && ($_GET['action'] ?? '') === 'token') {
    json_out(200, ['token' => issue_token()]);
}

if ($method === 'GET') {
    // Visiting contact.php directly: show the form with a token (works without JS)
    confirm_page([], [], 'Send us a message and one of the founders will read it.', $TOPICS);
}

if ($method !== 'POST') {
    header('Allow: GET, POST');
    wants_json() ? json_out(405, ['ok' => false, 'message' => 'Method not allowed.'])
                 : html_page(405, 'Method not allowed', '<p>Please use the form on the website.</p>');
}

$json = wants_json();

/* ---- Read + sanitise input --------------------------------------------- */
$values = [
    'name'         => clean((string) ($_POST['name'] ?? '')),
    'email'        => clean((string) ($_POST['email'] ?? '')),
    'organization' => clean((string) ($_POST['organization'] ?? '')),
    'topic'        => clean((string) ($_POST['topic'] ?? '')),
    'message'      => clean((string) ($_POST['message'] ?? ''), true),
];

/* ---- Honeypot: silently accept and drop ---------------------------------- */
if (trim((string) ($_POST['website'] ?? '')) !== '') {
    unset($_SESSION['csrf_token'], $_SESSION['csrf_time']);
    $json ? json_out(200, ['ok' => true, 'message' => 'Message received. We\'ll get back to you soon.'])
          : html_page(200, 'Message received', '<p class="lead">Thank you. We\'ll get back to you soon.</p><p><a class="link" href="./">Back to the site</a></p>');
}

/* ---- CSRF + timestamp ------------------------------------------------------- */
$posted   = (string) ($_POST['csrf_token'] ?? '');
$stored   = (string) ($_SESSION['csrf_token'] ?? '');
$issuedAt = (int) ($_SESSION['csrf_time'] ?? 0);
$age      = time() - $issuedAt;

if ($stored === '' || $posted === '' || !hash_equals($stored, $posted)) {
    if ($json) json_out(403, ['ok' => false, 'message' => 'Your session expired. Please try again.']);
    // No-JS first submit lands here: ask for a one-click confirmation
    confirm_page($values, ['_csrf' => '1'], 'One last step: please check your message and press “Transmit message” again.', $TOPICS);
}
if ($age > (int) $cfg('max_token_age', 7200)) {
    unset($_SESSION['csrf_token'], $_SESSION['csrf_time']);
    if ($json) json_out(403, ['ok' => false, 'message' => 'The form expired. Please try again.']);
    confirm_page($values, ['_csrf' => '1'], 'The form expired. Please press “Transmit message” again.', $TOPICS);
}
if ($age < (int) $cfg('min_seconds', 3)) {
    $json ? json_out(429, ['ok' => false, 'message' => 'That was quick! Please wait a moment and try again.'])
          : confirm_page($values, ['_csrf' => '1'], 'That was quick! Please wait a moment and send again.', $TOPICS);
}

/* ---- Cooldown ---------------------------------------------------------------- */
$last = (int) ($_SESSION['last_sent'] ?? 0);
$cooldown = (int) $cfg('cooldown', 60);
if ($last && time() - $last < $cooldown) {
    $wait = $cooldown - (time() - $last);
    $msg = "Message already sent. Please wait {$wait} seconds before sending another.";
    $json ? json_out(429, ['ok' => false, 'message' => $msg])
          : html_page(429, 'Please wait', '<p class="lead">' . e($msg) . '</p><p><a class="link" href="./#contact">Back to the site</a></p>');
}

/* ---- Rate limit (per IP) -------------------------------------------------- */
$rlMax    = (int) $cfg('rate_limit_max', 5);
$rlWindow = (int) $cfg('rate_limit_window', 3600);
if (($wait = rate_limit($rlMax, $rlWindow, false)) > 0) {
    $mins = (int) ceil($wait / 60);
    $msg = "Too many messages from your network. Please try again in about {$mins} minute" . ($mins === 1 ? '' : 's') . '.';
    header('Retry-After: ' . $wait);
    $json ? json_out(429, ['ok' => false, 'message' => $msg])
          : html_page(429, 'Please wait', '<p class="lead">' . e($msg) . '</p><p><a class="link" href="./#contact">Back to the site</a></p>');
}

/* ---- Validate ------------------------------------------------------------- */
$errors = [];
if (len($values['name']) < 2 || len($values['name']) > 100) {
    $errors['name'] = 'Please enter your name (2–100 characters).';
}
if (len($values['email']) > 190 || !filter_var($values['email'], FILTER_VALIDATE_EMAIL)) {
    $errors['email'] = 'Please enter a valid email address.';
}
if (len($values['organization']) > 150) {
    $errors['organization'] = 'Max 150 characters.';
}
if (!array_key_exists($values['topic'], $TOPICS)) {
    $errors['topic'] = 'Please choose a topic.';
}
if (len($values['message']) < 10 || len($values['message']) > 5000) {
    $errors['message'] = 'Please write a message of 10–5000 characters.';
}

if ($errors) {
    $json ? json_out(422, ['ok' => false, 'message' => 'Please check the highlighted fields.', 'errors' => $errors])
          : confirm_page($values, $errors, 'Please check the highlighted fields.', $TOPICS);
}

/* ---- Send ------------------------------------------------------------------ */
$required = ['smtp_host', 'smtp_username', 'smtp_password', 'mail_from', 'mail_to'];
$missing = array_filter($required, fn($k) => empty($config[$k] ?? null));
if (!is_array($config) || $missing) {
    log_error('config.php missing or incomplete' . ($missing ? ' (missing: ' . implode(', ', $missing) . ')' : ''));
    $msg = 'The message service is not configured yet. Please try again later.';
    $json ? json_out(500, ['ok' => false, 'message' => $msg]) : html_page(500, 'Not available', '<p class="lead">' . e($msg) . '</p>');
}

// Count this attempt now (validated input, about to hit SMTP). Re-check to close the race.
if (($wait = rate_limit($rlMax, $rlWindow, true)) > 0) {
    header('Retry-After: ' . $wait);
    $msg = 'Too many messages from your network. Please try again later.';
    $json ? json_out(429, ['ok' => false, 'message' => $msg])
          : html_page(429, 'Please wait', '<p class="lead">' . e($msg) . '</p><p><a class="link" href="./#contact">Back to the site</a></p>');
}

$topicLabel = $TOPICS[$values['topic']];
$org = $values['organization'] !== '' ? $values['organization'] : '—';
$sentAt = gmdate('Y-m-d H:i:s');
$subject = trim($cfg('subject_prefix', '[CentauriNET]') . ' ' . $topicLabel . ' — ' . $values['name']);

$text = "New message from the CentauriNET website\n"
      . str_repeat('=', 44) . "\n\n"
      . 'Name:         ' . $values['name'] . "\n"
      . 'Email:        ' . $values['email'] . "\n"
      . 'Organization: ' . $org . "\n"
      . 'Topic:        ' . $topicLabel . "\n"
      . 'Sent (UTC):   ' . $sentAt . "\n\n"
      . "Message:\n" . str_repeat('-', 44) . "\n"
      . wordwrap($values['message'], 76, "\n", false) . "\n\n"
      . "-- \nReply to this email to answer " . $values['name'] . " directly.\n";

$row = fn(string $k, string $v) => '<tr><th align="left" valign="top" style="padding:4px 16px 4px 0;color:#555;font-weight:600">'
    . e($k) . '</th><td style="padding:4px 0">' . $v . '</td></tr>';
$html = '<!DOCTYPE html><html><body style="margin:0;padding:24px;font:15px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111">'
      . '<h2 style="margin:0 0 16px;font-size:18px;color:#0E1C36">New message from the CentauriNET website</h2>'
      . '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:16px">'
      . $row('Name', e($values['name']))
      . $row('Email', '<a href="mailto:' . e($values['email']) . '">' . e($values['email']) . '</a>')
      . $row('Organization', e($org))
      . $row('Topic', e($topicLabel))
      . $row('Sent (UTC)', e($sentAt))
      . '</table>'
      . '<div style="padding:16px;border-left:3px solid #B9964B;background:#f7f5ef">'
      . nl2br(e($values['message']), false) . '</div>'
      . '<p style="margin-top:16px;color:#777;font-size:13px">Reply to this email to answer ' . e($values['name']) . ' directly.</p>'
      . '</body></html>';

$mail = new PHPMailer(true);
$sent = false;
try {
    $mail->isSMTP();
    $mail->Host       = (string) $config['smtp_host'];
    $mail->Port       = (int) $cfg('smtp_port', 465);
    $mail->SMTPAuth   = true;
    $mail->Username   = (string) $config['smtp_username'];
    $mail->Password   = (string) $config['smtp_password'];
    $enc = strtolower((string) $cfg('smtp_encryption', 'ssl'));
    $mail->SMTPSecure = $enc === 'tls' ? PHPMailer::ENCRYPTION_STARTTLS : ($enc === 'ssl' ? PHPMailer::ENCRYPTION_SMTPS : '');
    $mail->SMTPAutoTLS = $enc !== 'none';
    $mail->SMTPDebug  = 0;               // never echo the SMTP dialogue
    $mail->Timeout    = 15;
    $mail->CharSet    = PHPMailer::CHARSET_UTF8;
    $mail->XMailer    = 'CentauriNET contact form';

    $mail->setFrom((string) $config['mail_from'], (string) $cfg('mail_from_name', 'CentauriNET website'));
    $mail->Sender = (string) $config['mail_from'];   // envelope sender (bounces)
    foreach ((array) $config['mail_to'] as $to) {
        $mail->addAddress((string) $to);
    }
    // Validated with FILTER_VALIDATE_EMAIL; PHPMailer also guards against header injection
    $mail->addReplyTo($values['email'], $values['name']);

    $mail->Subject = $subject;
    $mail->isHTML(true);
    $mail->Body    = $html;
    $mail->AltBody = $text;

    $sent = $mail->send();
} catch (MailException $ex) {
    log_error('SMTP send failed: ' . $mail->ErrorInfo);
} catch (\Throwable $ex) {
    log_error('send failed: ' . get_class($ex) . ': ' . $ex->getMessage());
}

// Single-use token either way
unset($_SESSION['csrf_token'], $_SESSION['csrf_time']);

if (!$sent) {
    $msg = 'We couldn\'t send your message right now. Please try again later.';
    $json ? json_out(502, ['ok' => false, 'message' => $msg])
          : html_page(502, 'Not sent', '<p class="lead">' . e($msg) . '</p><p><a class="link" href="./#contact">Back to the site</a></p>');
}

$_SESSION['last_sent'] = time();
$ok = 'Message received — thank you, ' . $values['name'] . '. We\'ll get back to you soon.';
$json ? json_out(200, ['ok' => true, 'message' => $ok])
      : html_page(200, 'Message received', '<p class="lead">' . e($ok) . '</p><p><a class="btn" href="./">Back to the site</a></p>');
