<?php
/**
 * CentauriNET — contact form configuration (EXAMPLE)
 *
 * Copy this file to config.php and fill in real values.
 * config.php is git-ignored: never commit real addresses or credentials.
 */
return [
    // Where contact-form messages are delivered.
    'mail_to'        => 'hello@example.com',          // TODO: real inbox

    // Envelope sender. Use an address on the site's own domain so SPF/DKIM pass;
    // the visitor's address goes in Reply-To, never in From.
    'mail_from'      => 'website@example.com',         // TODO: real sender on your domain
    'mail_from_name' => 'CentauriNET website',

    // Prefix added to every subject line.
    'subject_prefix' => '[CentauriNET]',

    // Anti-abuse tuning.
    'min_seconds'    => 3,     // reject submissions faster than this after the form token was issued
    'max_token_age'  => 7200,  // seconds before a form token expires
    'cooldown'       => 60,    // seconds between two messages from the same session
];
