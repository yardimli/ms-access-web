<?php

function enforce_input_mask(mixed $value, array $column): mixed
{
    $mask = $column['inputMask'] ?? '';
    if ($value === null || $value === '' || $mask === '' || $mask === 'Password') return $value;
    $canonical = null;
    $temporal = in_array($column['type'] ?? '', ['Date/Time', 'Date & Time'], true);
    if ($temporal && preg_match('/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?$/', (string) $value, $date)) {
        if (!checkdate((int) $date[2], (int) $date[3], (int) $date[1])) throw new RuntimeException('Enter a valid calendar date.');
        $canonical = $value;
        if ($mask === '00/00/0000') $value = str_contains($column['inputMaskName'] ?? '', 'DD/MM') ? "$date[3]/$date[2]/$date[1]" : "$date[2]/$date[3]/$date[1]";
        elseif ($mask === '0000-00-00') $value = "$date[1]-$date[2]-$date[3]";
        elseif ($mask === '00:00' || $mask === '00:00:00') $value = ($date[4] ?? '00:00') . ($mask === '00:00:00' ? ':' . ($date[5] ?? '00') : '');
        else $canonical = null;
    }
    if (strlen($mask) > 256 || strlen((string) $value) > 4096) throw new RuntimeException('Input mask or value is too long.');
    $tokens = []; $case = ''; $quoted = false;
    $chars = preg_split('//u', $mask, -1, PREG_SPLIT_NO_EMPTY);
    foreach ($chars as $i => $c) {
        if ($c === '\\' && !$quoted) { $quoted = true; continue; }
        if (!$quoted && ($c === '>' || $c === '<')) { $case = $c; continue; }
        if (!$quoted && $c === '!') continue;
        $tokens[] = [$c, !$quoted && str_contains('09#L?Aa&C', $c), $case]; $quoted = false;
    }
    $input = preg_split('//u', (string) $value, -1, PREG_SPLIT_NO_EMPTY); $failed = [];
    $walk = function ($ti, $vi) use (&$walk, &$failed, $tokens, $input, $column) {
        $key = "$ti:$vi";
        if (isset($failed[$key])) return null;
        if ($ti === count($tokens)) return $vi === count($input) ? ['', ''] : null;
        [$token, $slot, $case] = $tokens[$ti];
        if (!$slot) {
            $next = null;
            if (($input[$vi] ?? null) === $token) $next = $walk($ti + 1, $vi + 1);
            $next ??= $walk($ti + 1, $vi);
            if ($next !== null) return [$token . $next[0], $next[1]];
        } else {
            $char = $input[$vi] ?? '';
            $pattern = match ($token) { '0' => '/^[0-9]$/', '9' => '/^[0-9 ]$/', '#' => '/^[0-9 +\-]$/', 'L', '?' => '/^[A-Za-z]$/', 'A', 'a' => '/^[A-Za-z0-9]$/', default => '/^.$/us' };
            if ($char !== '' && preg_match($pattern, $char)) {
                $next = $walk($ti + 1, $vi + 1);
                if ($next !== null) { $char = $case === '>' ? strtoupper($char) : ($case === '<' ? strtolower($char) : $char); return [$char . $next[0], $char . $next[1]]; }
            }
            if (str_contains('9#?aC', $token)) {
                $next = $walk($ti + 1, $vi);
                if ($next !== null) return $next;
            }
        }
        $failed[$key] = true; return null;
    };
    $result = $walk(0, 0);
    if ($result === null) throw new RuntimeException(($column['label'] ?? $column['name']) . ' must match input mask ' . $mask . '.');
    return $canonical ?? $result[($temporal || ($column['inputMaskStoreSymbols'] ?? true)) ? 0 : 1];
}

require_once __DIR__ . '/attachment_store.php';

function normalize_attachments(mixed $value): string
{
    if ($value === null || $value === '') return '';
    attachment_manifest((string)$value);
    return (string)$value;
}
