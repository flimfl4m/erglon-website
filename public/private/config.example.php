<?php
// public/private/config.example.php: the shape. Deploy writes the real config.php for staging and live.
return [
  'db' => ['host' => 'localhost', 'port' => 3306, 'name' => 'DATABASE-NAME', 'user' => 'DATABASE-USER', 'password' => 'DATABASE-PASSWORD'],
  'mail' => ['to' => 'OWNER-EMAIL', 'from' => 'website@DOMAIN', 'from_name' => 'BUSINESS-NAME'],
  'site_url' => 'https://DOMAIN',
];
