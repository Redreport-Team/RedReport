<?php
declare(strict_types=1);

header('Content-Type: application/atom+xml; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Content-Type-Options: nosniff');

$feedUrl = 'https://police.nd.edu/crime-prevention-safety/news.atom';
$feed = false;
$status = 0;

if (function_exists('curl_init')) {
    $request = curl_init($feedUrl);
    curl_setopt_array($request, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_USERAGENT => 'RedReport public alert feed reader',
        CURLOPT_HTTPHEADER => ['Accept: application/atom+xml, application/xml, text/xml'],
    ]);
    $feed = curl_exec($request);
    $status = (int) curl_getinfo($request, CURLINFO_RESPONSE_CODE);
    curl_close($request);
} else {
    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => 15,
            'header' => "Accept: application/atom+xml, application/xml, text/xml\r\nUser-Agent: RedReport public alert feed reader\r\n",
        ],
    ]);
    $feed = @file_get_contents($feedUrl, false, $context);
    if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $matches)) {
        $status = (int) $matches[1];
    }
}

if (!is_string($feed) || $feed === '' || $status < 200 || $status >= 300) {
    http_response_code(502);
    exit;
}

echo $feed;
