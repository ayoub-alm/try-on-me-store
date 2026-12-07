<?php
/**
 * Second import step: turns the imported Marwa products into configurable products with
 * colour + size variants and a full gallery per colour, like the product pages of marwa.com.
 *
 *   1. node var/marwa-import/scrape-details.js          (on the host: writes details.json + gallery/)
 *   2. bin/magento setup:upgrade                        (Marwa_Catalog creates the color / size / marwa_materials attributes)
 *   3. bin/clinotty php var/marwa-import/import-variants.php
 *      bin/clinotty php var/marwa-import/import-variants.php --only=R5513H27,R5512H27   (a few products)
 *      ... --force   re-imports products that are already configurable (their old variants are deleted first)
 *   4. bin/magento indexer:reindex && bin/magento cache:flush
 *
 * The parent keeps its entity id, URL key and categories; children are "Not visible individually".
 * Images of one colour are uploaded once (to the parent for the first colour, to the first child of that
 * colour otherwise) and linked to every child of the colour, so the gallery follows the selected colour
 * without copying the files once per size.
 */
declare(strict_types=1);

use Magento\Catalog\Api\ProductRepositoryInterface;
use Magento\Catalog\Model\Product;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Visibility;
use Magento\Catalog\Model\ProductFactory;
use Magento\Catalog\Model\ResourceModel\Product\Gallery as GalleryResource;
use Magento\ConfigurableProduct\Helper\Product\Options\Factory as OptionsFactory;
use Magento\ConfigurableProduct\Model\Product\Type\Configurable;
use Magento\Framework\App\Bootstrap;
use Magento\Framework\App\Filesystem\DirectoryList;
use Magento\Framework\App\ResourceConnection;

require __DIR__ . '/../../app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(\Magento\Framework\App\State::class)->setAreaCode('adminhtml');
$om->get(\Magento\Store\Model\StoreManagerInterface::class)->setCurrentStore(0);
$om->get(\Magento\Framework\Registry::class)->register('isSecureArea', true); // allows deleting old variants

$details = json_decode((string)file_get_contents(__DIR__ . '/details.json'), true) ?: [];
// Options are read from the command line: environment variables do not reach the container through bin/clinotty.
$args = array_slice($argv ?? [], 1);
$onlyArg = (string)(preg_grep('/^--only=/', $args) ? substr((string)current(preg_grep('/^--only=/', $args)), 7) : '');
$only = array_filter(array_map('trim', explode(',', $onlyArg)));
$force = in_array('--force', $args, true);

/** @var ResourceConnection $resource */
$resource = $om->get(ResourceConnection::class);
$db = $resource->getConnection();
$t = fn (string $name) => $resource->getTableName($name);
$eavConfig = $om->get(\Magento\Eav\Model\Config::class);
$colorAttr = $eavConfig->getAttribute('catalog_product', 'color');
$sizeAttr = $eavConfig->getAttribute('catalog_product', 'size');
if (!$colorAttr->getId() || !$sizeAttr->getId()) {
    fwrite(STDERR, "Attributes color / size are missing: run bin/magento setup:upgrade first (module Marwa_Catalog).\n");
    exit(1);
}
$repo = $om->get(ProductRepositoryInterface::class);
$factory = $om->get(ProductFactory::class);
$optionsFactory = $om->get(OptionsFactory::class);
$galleryProcessor = $om->get(Product\Gallery\Processor::class);
$galleryResource = $om->get(GalleryResource::class);
$action = $om->get(\Magento\Catalog\Model\ResourceModel\Product\Action::class);
$mediaDir = $om->get(\Magento\Framework\Filesystem::class)->getDirectoryWrite(DirectoryList::MEDIA);
$mediaDir->create('import/marwa-gallery');
$mediaGalleryAttrId = (int)$eavConfig->getAttribute('catalog_product', 'media_gallery')->getId();
$setId = (int)$om->get(Product::class)->getDefaultAttributeSetId();

// ---------------------------------------------------------------- helpers
$slug = function (string $s): string {
    $s = transliterator_transliterate('Any-Latin; Latin-ASCII; Lower()', $s);
    return trim((string)preg_replace('/[^a-z0-9]+/', '-', $s), '-');
};
$titleCase = fn (string $s) => mb_convert_case(mb_strtolower(trim($s)), MB_CASE_TITLE, 'UTF-8');

/** Colour name -> hex, for colours that marwa.com shows with a picture instead of a hex value. */
$colorHex = function (string $label): string {
    static $map = [
        'dark purple' => '#4b2a4a', 'light pink' => '#f4c9d6', 'light blue' => '#a9c8e8', 'bleu ciel' => '#a9c8e8',
        'sky blue' => '#a9c8e8', 'dark blue' => '#1f2a44', 'dark green' => '#2f4f3a', 'light grey' => '#c8c8c8',
        'dark grey' => '#4a4a4a', 'off white' => '#f4f1ea', 'grey melange' => '#9a9a9a', 'grey mélange' => '#9a9a9a',
        'dark brown' => '#4a2e20', 'light beige' => '#e8dcc5', 'old pink' => '#c9939b', 'vieux rose' => '#c9939b',
        'black' => '#000000', 'noir' => '#000000', 'white' => '#ffffff', 'blanc' => '#ffffff', 'ecru' => '#f1ead8',
        'écru' => '#f1ead8', 'ivory' => '#f3eee0', 'ivoire' => '#f3eee0', 'cream' => '#f5f0e1', 'creme' => '#f5f0e1',
        'crème' => '#f5f0e1', 'beige' => '#d9c7a7', 'sand' => '#d8c3a5', 'sable' => '#d8c3a5', 'stone' => '#b8b0a2',
        'nude' => '#e3bc9a', 'camel' => '#b58153', 'cognac' => '#9a5b2d', 'tan' => '#c19a6b', 'caramel' => '#a86b32',
        'brown' => '#5b3a29', 'marron' => '#5b3a29', 'chocolat' => '#4a2e20', 'chocolate' => '#4a2e20', 'coffee' => '#6f4e37',
        'mocha' => '#7b5b4a', 'taupe' => '#8b7d6b', 'grey' => '#8e8e8e', 'gray' => '#8e8e8e', 'gris' => '#8e8e8e',
        'anthracite' => '#3b3b3b', 'charcoal' => '#36454f', 'navy' => '#1f2a44', 'marine' => '#1f2a44', 'blue' => '#3a5ba0',
        'bleu' => '#3a5ba0', 'denim' => '#4a6a8a', 'indigo' => '#3f4a8a', 'turquoise' => '#3fb5b0', 'petrol' => '#1f5f6b',
        'green' => '#3e6b48', 'vert' => '#3e6b48', 'emerald' => '#1f7a55', 'olive' => '#6b6b3a', 'khaki' => '#7a7448',
        'kaki' => '#7a7448', 'mint' => '#a8d5ba', 'sage' => '#9caf88', 'red' => '#b22222', 'rouge' => '#b22222',
        'bordeaux' => '#6d1a2a', 'burgundy' => '#6d1a2a', 'wine' => '#5e1a2b', 'brick' => '#9c4a3a', 'rust' => '#a0522d',
        'rouille' => '#a0522d', 'terracotta' => '#c0603f', 'pink' => '#e8a5b8', 'rose' => '#e8a5b8', 'blush' => '#efc2c0',
        'fuchsia' => '#c2185b', 'coral' => '#f08070', 'corail' => '#f08070', 'salmon' => '#f19b85', 'saumon' => '#f19b85',
        'purple' => '#6a3d8f', 'violet' => '#6a3d8f', 'plum' => '#6b3050', 'prune' => '#6b3050', 'mauve' => '#b784a7',
        'lilac' => '#c8a2c8', 'lilas' => '#c8a2c8', 'lavender' => '#b9a7d6', 'yellow' => '#e8c547', 'jaune' => '#e8c547',
        'mustard' => '#c9a227', 'moutarde' => '#c9a227', 'orange' => '#e07b39', 'gold' => '#c9a54c', 'doré' => '#c9a54c',
        'dore' => '#c9a54c', 'silver' => '#c0c0c0', 'argent' => '#c0c0c0', 'bronze' => '#8c6239', 'peach' => '#f6c4a1',
        'pêche' => '#f6c4a1', 'peche' => '#f6c4a1', 'aubergine' => '#3d1f3a', 'melange' => '#9a9a9a',
        'geode' => '#6e6a7a', 'snow ice' => '#e9eef2', 'snow i bleach' => '#d5e0ea', 'bleach' => '#c8d6e5',
        'terracota' => '#c0603f', 'brique' => '#9c4a3a', 'colorful leaves' => '#a8743f', 'abstract aqua' => '#5fa8b0',
        'soft flowers' => '#e6c7c2', 'naive multico' => '#c98f6b', 'moustard' => '#c9a227', 'multico abstract' => '#8a6f9e',
        'scarab' => '#2f4f4f', 'leopard' => '#b08850', 'multico' => '#b07a5a',
    ];
    static $keys = null;
    if ($keys === null) {
        $keys = array_keys($map);
        usort($keys, fn ($a, $b) => mb_strlen($b) <=> mb_strlen($a)); // "dark purple" before "purple"
    }
    $l = ' ' . mb_strtolower(str_replace(['_', '-'], ' ', $label)) . ' ';
    foreach ($keys as $k) {
        if (str_contains($l, ' ' . $k . ' ') || str_contains($l, ' ' . $k)) {
            return $map[$k];
        }
    }
    return '#9e9e9e';
};

$sizeOrder = function (string $label): int {
    static $letters = ['XXXS' => 1, 'XXS' => 2, 'XS' => 3, 'S' => 4, 'M' => 5, 'L' => 6, 'XL' => 7, 'XXL' => 8, '2XL' => 8,
        'XXXL' => 9, '3XL' => 9, '4XL' => 10, '5XL' => 11];
    $u = strtoupper(trim($label));
    if (isset($letters[$u])) {
        return $letters[$u];
    }
    if (is_numeric($u)) {
        return 100 + (int)round((float)$u * 10);
    }
    return in_array($u, ['TU', 'TAILLE UNIQUE', 'UNIQUE', 'ONE SIZE'], true) ? 900 : 1000;
};

/** Option id for a label, created with its swatch (type 1 = colour, type 0 = text) when missing. */
$optionCache = [];
$getOption = function ($attribute, string $label, int $swatchType, string $swatchValue, int $sort)
    use ($db, $t, &$optionCache): int {
    $attrId = (int)$attribute->getId();
    $key = $attrId . '|' . mb_strtolower($label);
    if (isset($optionCache[$key])) {
        return $optionCache[$key];
    }
    $id = (int)$db->fetchOne(
        $db->select()->from(['o' => $t('eav_attribute_option')], 'option_id')
            ->join(['v' => $t('eav_attribute_option_value')], 'v.option_id = o.option_id AND v.store_id = 0', [])
            ->where('o.attribute_id = ?', $attrId)->where('LOWER(v.value) = ?', mb_strtolower($label))
    );
    if (!$id) {
        $db->insert($t('eav_attribute_option'), ['attribute_id' => $attrId, 'sort_order' => $sort]);
        $id = (int)$db->lastInsertId($t('eav_attribute_option'));
        $db->insert($t('eav_attribute_option_value'), ['option_id' => $id, 'store_id' => 0, 'value' => $label]);
    }
    $hasSwatch = (int)$db->fetchOne(
        $db->select()->from($t('eav_attribute_option_swatch'), 'swatch_id')->where('option_id = ?', $id)->where('store_id = 0')
    );
    if (!$hasSwatch) {
        $db->insert($t('eav_attribute_option_swatch'), ['option_id' => $id, 'store_id' => 0, 'type' => $swatchType, 'value' => $swatchValue]);
    }
    return $optionCache[$key] = $id;
};

/** Copies gallery files into pub/media and adds them to the product (first one gets every image role). */
$addImages = function (Product $product, array $files) use ($mediaDir, $galleryProcessor): int {
    $n = 0;
    foreach ($files as $file) {
        $src = __DIR__ . '/gallery/' . $file;
        if (!is_file($src) || !filesize($src)) {
            continue;
        }
        $tmp = 'import/marwa-gallery/' . $file;
        if (!$mediaDir->isExist($tmp)) {
            $mediaDir->writeFile($tmp, (string)file_get_contents($src));
        }
        $roles = $n === 0 ? ['image', 'small_image', 'thumbnail', 'swatch_image'] : null;
        $galleryProcessor->addImage($product, $mediaDir->getAbsolutePath($tmp), $roles, false, false);
        $n++;
    }
    return $n;
};

/** Gallery rows of a saved product: [[value_id, file, position], ...] */
$galleryOf = function (int $entityId) use ($db, $t): array {
    return $db->fetchAll(
        $db->select()->from(['e' => $t('catalog_product_entity_media_gallery_value_to_entity')], [])
            ->join(['g' => $t('catalog_product_entity_media_gallery')], 'g.value_id = e.value_id', ['value_id', 'file' => 'value'])
            ->joinLeft(['v' => $t('catalog_product_entity_media_gallery_value')],
                'v.value_id = g.value_id AND v.entity_id = e.entity_id AND v.store_id = 0', ['position'])
            ->where('e.entity_id = ?', $entityId)->order('v.position ASC')
    );
};

/** Links already stored images to other products (no file copy) and gives them the image roles. */
$shareImages = function (array $rows, array $entityIds) use ($db, $t, $galleryResource, $action): void {
    if (!$rows || !$entityIds) {
        return;
    }
    foreach ($entityIds as $entityId) {
        foreach ($rows as $i => $row) {
            $galleryResource->bindValueToEntity((int)$row['value_id'], (int)$entityId);
            $db->insertOnDuplicate($t('catalog_product_entity_media_gallery_value'), [
                'value_id' => (int)$row['value_id'], 'store_id' => 0, 'entity_id' => (int)$entityId,
                'label' => null, 'position' => $i + 1, 'disabled' => 0,
            ]);
        }
    }
    $file = $rows[0]['file'];
    $action->updateAttributes($entityIds, ['image' => $file, 'small_image' => $file, 'thumbnail' => $file, 'swatch_image' => $file], 0);
};

// ---------------------------------------------------------------- import
$done = $skipped = $failed = 0;
foreach ($details as $sku => $d) {
    if ($only && !in_array($sku, $only, true)) {
        continue;
    }
    try {
        try {
            /** @var Product $parent */
            $parent = $repo->get($sku, true, 0, true);
        } catch (\Magento\Framework\Exception\NoSuchEntityException $e) {
            echo "skip $sku: not in the catalog\n";
            $skipped++;
            continue;
        }
        $colors = array_values(array_filter($d['colors'] ?? [], fn ($c) => !empty($c['files']) || $c['label'] !== ''));
        $sizes = $d['sizes'] ?? [];
        usort($sizes, fn ($a, $b) => $sizeOrder($a['label']) <=> $sizeOrder($b['label']));
        $useColor = (bool)array_filter($colors, fn ($c) => trim((string)$c['label']) !== '');
        $useSize = (bool)$sizes;
        if (!$colors) {
            $colors = [['label' => '', 'hex' => null, 'files' => []]];
        }

        if ($parent->getTypeId() === Configurable::TYPE_CODE) {
            if (!$force) {
                echo "skip $sku: already configurable (--force to redo)\n";
                $skipped++;
                continue;
            }
            foreach ($parent->getTypeInstance()->getUsedProducts($parent) as $old) {
                $repo->delete($old);
            }
            $parent = $repo->get($sku, true, 0, true);
        }

        $name = (string)$parent->getName();
        $price = (float)$parent->getPrice();
        $special = $parent->getSpecialPrice() !== null && $parent->getSpecialPrice() !== '' ? (float)$parent->getSpecialPrice() : null;

        // Content: "Détails" (description) and "Matières"
        if (!empty($d['description'])) {
            $parent->setDescription($d['description']);
        }
        if (!empty($d['materials'])) {
            $parent->setData('marwa_materials', $d['materials']);
        }

        // Parent gallery = images of the first colour (replaces the single listing image)
        $existing = (array)($parent->getMediaGallery('images') ?: []);
        if (!empty($colors[0]['files'])) {
            foreach ($existing as $img) {
                if (!empty($img['file'])) {
                    $galleryProcessor->removeImage($parent, $img['file']);
                }
            }
            $addImages($parent, $colors[0]['files']);
        }

        if (!$useColor && !$useSize) { // nothing to choose: stays a simple product with a bigger gallery
            $parent->save();
            echo "ok   $sku (simple, " . count($colors[0]['files']) . " images)\n";
            $done++;
            continue;
        }

        // Children: one per colour x size
        $childIds = [];
        $byColor = [];
        $colorValues = $sizeValues = [];
        foreach ($colors as $ci => $color) {
            $colorLabel = $titleCase((string)$color['label']);
            $colorId = null;
            if ($useColor) {
                $hex = $color['hex'] ?: $colorHex($colorLabel);
                $colorId = $getOption($colorAttr, $colorLabel, 1, strtolower($hex), 0);
                $colorValues[$colorId] = $colorLabel;
            }
            $sizeList = $useSize ? $sizes : [['label' => '']];
            foreach ($sizeList as $size) {
                $sizeLabel = strtoupper(trim((string)$size['label']));
                $sizeId = null;
                if ($useSize) {
                    $sizeId = $getOption($sizeAttr, $sizeLabel, 0, $sizeLabel, $sizeOrder($sizeLabel));
                    $sizeValues[$sizeId] = $sizeLabel;
                }
                $inStock = $useSize
                    ? (bool)($d['combos'][$color['label']][$size['label']] ?? false)
                    : (bool)array_filter((array)($d['combos'][$color['label']] ?? [true]));
                if (!$useSize && !isset($d['combos'][$color['label']])) {
                    $inStock = true;
                }
                $childSku = implode('-', array_filter([$sku, $useColor ? strtoupper($slug($colorLabel)) : null, $sizeLabel ?: null]));
                try {
                    $child = $repo->get($childSku, true, 0, true);
                } catch (\Magento\Framework\Exception\NoSuchEntityException $e) {
                    $child = $factory->create();
                }
                $child->setStoreId(0)->setSku($childSku)
                    ->setName(trim($name . ' ' . $colorLabel . ' ' . $sizeLabel))
                    ->setAttributeSetId($setId)->setTypeId('simple')
                    ->setVisibility(Visibility::VISIBILITY_NOT_VISIBLE)->setStatus(Status::STATUS_ENABLED)
                    ->setWebsiteIds([1])->setPrice($price)->setSpecialPrice($special)
                    ->setWeight(0.5)->setTaxClassId(0)->setUrlKey($slug($childSku))
                    ->setStockData([
                        'use_config_manage_stock' => 1,
                        'qty' => $inStock ? 50 : 0,
                        'is_in_stock' => $inStock ? 1 : 0,
                    ]);
                if ($colorId) {
                    $child->setData('color', $colorId);
                }
                if ($sizeId) {
                    $child->setData('size', $sizeId);
                }
                // The first child of every colour after the first one carries that colour's files.
                $carrier = $ci > 0 && empty($byColor[$ci]) && !empty($color['files']);
                if ($carrier) {
                    $addImages($child, $color['files']);
                }
                $child->save();
                $childIds[] = (int)$child->getId();
                $byColor[$ci][] = ['id' => (int)$child->getId(), 'carrier' => $carrier];
            }
        }

        // Configurable options + links
        $attributesData = [];
        $pos = 0;
        foreach ([[$useColor, $colorAttr, $colorValues, 'Couleur'], [$useSize, $sizeAttr, $sizeValues, 'Taille']] as [$use, $attr, $values, $label]) {
            if (!$use) {
                continue;
            }
            $attributesData[] = [
                'attribute_id' => (int)$attr->getId(),
                'code' => $attr->getAttributeCode(),
                'label' => $label,
                'position' => (string)$pos++,
                'values' => array_map(fn ($id) => ['label' => $values[$id], 'attribute_id' => (int)$attr->getId(), 'value_index' => $id], array_keys($values)),
            ];
        }
        $parent->setTypeId(Configurable::TYPE_CODE);
        $extension = $parent->getExtensionAttributes();
        $extension->setConfigurableProductOptions($optionsFactory->create($attributesData));
        $extension->setConfigurableProductLinks($childIds);
        $parent->setExtensionAttributes($extension);
        $parent->setStockData(['use_config_manage_stock' => 1, 'is_in_stock' => 1]);
        $parent->save();

        // Share each colour's images with the other children of that colour
        foreach ($byColor as $ci => $children) {
            if ($ci === 0) {
                $rows = $galleryOf((int)$parent->getId());
                $targets = array_column($children, 'id');
            } else {
                $carrierIds = array_column(array_filter($children, fn ($c) => $c['carrier']), 'id');
                if (!$carrierIds) {
                    continue;
                }
                $rows = $galleryOf((int)$carrierIds[0]);
                $targets = array_values(array_diff(array_column($children, 'id'), $carrierIds));
            }
            $shareImages($rows, $targets);
        }

        $done++;
        echo sprintf("ok   %s (%d colour%s, %d size%s, %d variants)\n", $sku, count($colorValues), count($colorValues) > 1 ? 's' : '',
            count($sizeValues), count($sizeValues) > 1 ? 's' : '', count($childIds));
    } catch (\Throwable $e) {
        $failed++;
        echo "FAIL $sku: " . $e->getMessage() . "\n";
    }
}
$eavConfig->clear();
echo "done: $done, skipped: $skipped, failed: $failed\n";
echo "Next: bin/magento indexer:reindex && bin/magento cache:flush\n";
