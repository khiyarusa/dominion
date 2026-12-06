<?php
/**
 * Same-origin API proxy for hosting the Dominion frontend on cPanel.
 *
 * The browser only ever talks to this origin (for example
 * https://mozmox.anony.ir). Apache rewrites /api/* here and this script
 * forwards the request to the Cloudflare Worker, preserving cookies and the
 * CSRF header. The Worker keeps the game state in D1; this file is stateless.
 *
 * The proxy key lets the Worker rate-limit by the real client IP instead of
 * the shared cPanel server IP. Keep it in a file outside the document root.
 */

declare(strict_types=1);

const DOMINION_TARGET = 'https://dominion-player.z-e-u-s-r2oat3.workers.dev';
const DOMINION_KEY_FILE = '/home/mozmoxan/dominion-proxy.key';
const DOMINION_MAX_BODY = 262144; // 256 KiB is plenty for game actions

$uri = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '/';
$path = parse_url($uri, PHP_URL_PATH);
if (!is_string($path) || !preg_match('#^/api/#', $path)) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"ok":false,"error":"not_found"}';
    exit;
}

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string) $_SERVER['REQUEST_METHOD']) : 'GET';
if (!in_array($method, array('GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'), true)) {
    http_response_code(405);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"ok":false,"error":"method_not_allowed"}';
    exit;
}

$body = file_get_contents('php://input');
if ($body === false) {
    $body = '';
}
if (strlen($body) > DOMINION_MAX_BODY) {
    http_response_code(413);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"ok":false,"error":"payload_too_large"}';
    exit;
}

$headers = array(
    'Accept: application/json',
    'Accept-Encoding: identity',
    'X-DMN-Client-IP: ' . (isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : ''),
);

$key = trim((string) @file_get_contents(DOMINION_KEY_FILE));
if ($key !== '') {
    $headers[] = 'X-DMN-Proxy-Key: ' . $key;
}

// Forward only the game session cookie; other cookies on the domain stay local.
if (!empty($_SERVER['HTTP_COOKIE'])) {
    $sessionCookies = array();
    foreach (explode(';', $_SERVER['HTTP_COOKIE']) as $rawCookie) {
        $name = trim(explode('=', $rawCookie, 2)[0]);
        if ($name === '__Host-dmn_sid' || $name === 'dmn_sid') {
            $sessionCookies[] = trim($rawCookie);
        }
    }
    if ($sessionCookies) {
        $headers[] = 'Cookie: ' . implode('; ', $sessionCookies);
    }
}

$forward = array(
    'CONTENT_TYPE' => 'Content-Type',
    'HTTP_X_CSRF' => 'X-CSRF',
    'HTTP_ORIGIN' => 'Origin',
    'HTTP_REFERER' => 'Referer',
    'HTTP_USER_AGENT' => 'User-Agent',
    'HTTP_ACCEPT_LANGUAGE' => 'Accept-Language',
);
foreach ($forward as $serverKey => $headerName) {
    if (!empty($_SERVER[$serverKey])) {
        $headers[] = $headerName . ': ' . $_SERVER[$serverKey];
    }
}

$ch = curl_init(DOMINION_TARGET . $uri);
if ($ch === false) {
    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"ok":false,"error":"proxy_init_failed"}';
    exit;
}

$responseHeaders = array();
$status = 0;

curl_setopt_array($ch, array(
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HEADER => false,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 8,
    CURLOPT_TIMEOUT => 22,
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_ENCODING => 'identity',
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_HEADERFUNCTION => function ($curl, $line) use (&$responseHeaders, &$status) {
        $length = strlen($line);
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match)) {
            $status = (int) $match[1];
            $responseHeaders = array();
            return $length;
        }
        $colon = strpos($line, ':');
        if ($colon !== false) {
            $name = trim(substr($line, 0, $colon));
            $value = trim(substr($line, $colon + 1));
            if ($name !== '') {
                $responseHeaders[] = array($name, $value);
            }
        }
        return $length;
    },
));

if ($method !== 'GET' && $method !== 'HEAD') {
    curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
}

$payload = curl_exec($ch);
if ($payload === false) {
    $error = curl_error($ch);
    curl_close($ch);
    error_log('dominion proxy upstream failure: ' . $error, 3, '/home/mozmoxan/dominion-proxy.log');
    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"ok":false,"error":"upstream_unreachable"}';
    exit;
}

$curlStatus = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
curl_close($ch);

http_response_code($status > 0 ? $status : $curlStatus);

$hopByHop = array(
    'connection', 'transfer-encoding', 'content-length', 'keep-alive',
    'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'upgrade',
    'content-encoding', 'server', 'report-to', 'nel',
);
foreach ($responseHeaders as $pair) {
    $name = $pair[0];
    $value = $pair[1];
    $lower = strtolower($name);
    if (in_array($lower, $hopByHop, true) || strpos($lower, 'cf-') === 0) {
        continue;
    }
    header($name . ': ' . $value, false);
}
header('X-Content-Type-Options: nosniff', true);

echo $payload;
