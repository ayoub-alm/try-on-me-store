<?php
declare(strict_types=1);

namespace Marwa\Storefront\Model;

use Magento\Catalog\Model\Product;
use Magento\Eav\Model\Config as EavConfig;
use Magento\Framework\App\ResourceConnection;
use Magento\Store\Model\StoreManagerInterface;

/**
 * What the V2 storefront needs to talk to the Magento cart: it knows products by SKU and choices by their
 * label, the cart wants entity ids and option ids.
 *
 *   attributs: {"color": 93, "size": 137}                  attribute ids
 *   options:   {"color": {"black": 12, ...}, "size": {...}} option ids by label (lower case, admin value)
 *   produits:  {"R5485H27": [1234, ["color", "size"]]}     entity id and attributes to choose, by SKU
 *
 * Only products that are sold on their own are listed (the variants of a configurable product are not).
 */
class Bridge
{
    private const ATTRIBUTES = ['color', 'size'];

    public function __construct(
        private readonly ResourceConnection $resource,
        private readonly EavConfig $eavConfig,
        private readonly StoreManagerInterface $storeManager
    ) {
    }

    /**
     * @return array{attributs: array<string,int>, options: array<string,object>, produits: object}
     */
    public function data(): array
    {
        $db = $this->resource->getConnection();
        $table = fn (string $name): string => $this->resource->getTableName($name);

        $attributes = $options = [];
        foreach (self::ATTRIBUTES as $code) {
            $id = (int)$this->eavConfig->getAttribute(Product::ENTITY, $code)->getId();
            if (!$id) {
                continue;
            }
            $attributes[$code] = $id;
            $rows = $db->fetchAll(
                $db->select()->from(['o' => $table('eav_attribute_option')], ['option_id'])
                    ->join(['v' => $table('eav_attribute_option_value')], 'v.option_id = o.option_id AND v.store_id = 0', ['value'])
                    ->where('o.attribute_id = ?', $id)
            );
            $labels = [];
            foreach ($rows as $row) {
                $labels[mb_strtolower(trim((string)$row['value']))] = (int)$row['option_id'];
            }
            $options[$code] = (object)$labels; // an object even when every label is a number (sizes 36, 38...)
        }

        $choices = [];
        $rows = $db->fetchAll(
            $db->select()->from(['s' => $table('catalog_product_super_attribute')], ['product_id'])
                ->join(['a' => $table('eav_attribute')], 'a.attribute_id = s.attribute_id', ['attribute_code'])
                ->order(['s.product_id ASC', 's.position ASC'])
        );
        foreach ($rows as $row) {
            $choices[(int)$row['product_id']][] = (string)$row['attribute_code'];
        }

        $products = [];
        $rows = $db->fetchAll(
            $db->select()->from(['e' => $table('catalog_product_entity')], ['entity_id', 'sku'])
                ->join(['w' => $table('catalog_product_website')], 'w.product_id = e.entity_id', [])
                ->joinLeft(['l' => $table('catalog_product_super_link')], 'l.product_id = e.entity_id', [])
                ->where('w.website_id = ?', (int)$this->storeManager->getStore()->getWebsiteId())
                ->where('l.product_id IS NULL')
        );
        foreach ($rows as $row) {
            $id = (int)$row['entity_id'];
            $products[(string)$row['sku']] = [$id, $choices[$id] ?? []];
        }

        return ['attributs' => $attributes, 'options' => $options, 'produits' => (object)$products];
    }
}
