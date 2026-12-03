<?php
/**
 * CentauriNET — contact form configuration (EXAMPLE)
 *
 * Copy this file to config.php and fill in real values.
 * config.php is git-ignored and blocked by .htaccess: never commit real credentials.
 *
 * The form sends mail through authenticated SMTP (PHPMailer, vendored in /vendor/phpmailer).
 * Use a real mailbox on the site's own domain (e.g. website@centaurinet.it), created in
 * your hosting control panel; its SMTP settings are listed there.
 *
 * Typical values for Italian hosts (check your provider's docs):
 *   Aruba ............ smtps.aruba.it          465 ssl
 *   Register.it ...... authsmtp.securemail.pro 465 ssl
 *   SiteGround ....... mail.<your-domain>      465 ssl
 *   Netsons .......... mail.<your-domain>      465 ssl
 *   Gmail / Workspace  smtp.gmail.com          465 ssl  (needs an App Password, not your login password)
 * If port 465 is blocked, try 587 with 'tls' (STARTTLS).
 */
return [
    /* ---- SMTP server -------------------------------------------------------- */
    'smtp_host'       => 'smtps.example.it',       // TODO: your provider's SMTP host
    'smtp_port'       => 465,                      // 465 = SMTP over SSL (implicit TLS); 587 = STARTTLS
    'smtp_encryption' => 'ssl',                    // 'ssl' for port 465, 'tls' for port 587
    'smtp_username'   => 'website@example.it',     // TODO: usually the full mailbox address
    'smtp_password'   => 'change-me',              // TODO: the mailbox password (or app password)

    /* ---- Addresses ------------------------------------------------------------ */
    // Sender. Must be the authenticated mailbox (or an alias of it) on the site's own domain,
    // otherwise many hosts refuse the message and SPF/DKIM fail. The visitor's address goes
    // in Reply-To, never in From: just press "Reply" to answer them.
    'mail_from'       => 'website@example.it',     // TODO
    'mail_from_name'  => 'CentauriNET website',

    // Where messages are delivered. A string, or an array for several inboxes.
    'mail_to'         => 'hello@example.it',       // TODO: real inbox

    // Prefix added to every subject line.
    'subject_prefix'  => '[CentauriNET]',

    /* ---- Anti-abuse ----------------------------------------------------------- */
    'min_seconds'       => 3,     // reject submissions faster than this after the form token was issued
    'max_token_age'     => 7200,  // seconds before a form token expires
    'cooldown'          => 60,    // seconds between two messages from the same browser session
    'rate_limit_max'    => 5,     // max messages per IP address...
    'rate_limit_window' => 3600,  // ...in this many seconds (1 hour)

    /* ---- Private storage -------------------------------------------------------- */
    // Rate-limit counters and the error log (logs/contact.log). The default folder is
    // blocked by .htaccess; a path outside the web root is even better, e.g.
    // dirname(__DIR__) . '/centaurinet-storage'. Must be writable by PHP.
    'storage_dir'     => __DIR__ . '/storage',
];
