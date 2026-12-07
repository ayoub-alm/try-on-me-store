<?php
/**
 * Replace catalog product images with the high-resolution originals downloaded by upgrade-images.js.
 * Matches pub/media/catalog/product/x/y/<name>[_N].<ext> against var/marwa-import/gallery/<name>.<ext>.
 *
 * Run: bin/clinotty php var/marwa-import/apply-hd-images.php   (then: bin/clinotty rm -rf pub/media/catalog/product/cache)
 */
$root = dirname(__DIR__, 2);
$source = __DIR__ . '/gallery';
$media = $root . '/pub/media/catalog/product';

$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($media, FilesystemIterator::SKIP_DOTS));
$copied = $same = $missing = 0;
foreach ($it as $file) {
    $path = $file->getPathname();
    if (strpos($path, '/cache/') !== false || !$file->isFile()) {
        continue;
    }
    $name = $file->getFilename();
    $candidates = [$name, preg_replace('/_\d+(\.[a-z0-9]+)$/i', '$1', $name)];
    $hd = null;
    foreach ($candidates as $candidate) {
        if (is_file($source . '/' . $candidate)) {
            $hd = $source . '/' . $candidate;
            break;
        }
    }
    if (!$hd) {
        $missing++;
        continue;
    }
    if (filesize($hd) === $file->getSize() && md5_file($hd) === md5_file($path)) {
        $same++;
        continue;
    }
    copy($hd, $path);
    $copied++;
}
printf("copied %d, already HD %d, no source %d\n", $copied, $same, $missing);
