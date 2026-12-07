<?php
declare(strict_types=1);

namespace Marwa\Catalog\Setup\Patch\Data;

use Magento\Catalog\Model\Product;
use Magento\Catalog\Model\ResourceModel\Eav\Attribute;
use Magento\Eav\Model\Entity\Attribute\ScopedAttributeInterface;
use Magento\Eav\Setup\EavSetup;
use Magento\Eav\Setup\EavSetupFactory;
use Magento\Framework\Setup\ModuleDataSetupInterface;
use Magento\Framework\Setup\Patch\DataPatchInterface;

/**
 * Attributes used by the marwa.com-like product page:
 *  - color : visual swatch (round colour dot), selecting it switches the gallery;
 *  - size  : text swatch (round size buttons);
 *  - marwa_materials : HTML text shown in the "Matières" panel.
 * Options are created by var/marwa-import/import-variants.php.
 */
class AddVariantAttributes implements DataPatchInterface
{
    public function __construct(
        private readonly ModuleDataSetupInterface $moduleDataSetup,
        private readonly EavSetupFactory $eavSetupFactory
    ) {
    }

    public function apply(): self
    {
        $this->moduleDataSetup->getConnection()->startSetup();
        /** @var EavSetup $eavSetup */
        $eavSetup = $this->eavSetupFactory->create(['setup' => $this->moduleDataSetup]);
        $entity = Product::ENTITY;

        if (!$eavSetup->getAttributeId($entity, 'color')) {
            $eavSetup->addAttribute($entity, 'color', [
                'type' => 'int', 'input' => 'select', 'label' => 'Color',
                'global' => ScopedAttributeInterface::SCOPE_GLOBAL, 'user_defined' => true, 'required' => false,
            ]);
        }
        if (!$eavSetup->getAttributeId($entity, 'size')) {
            $eavSetup->addAttribute($entity, 'size', [
                'type' => 'int',
                'input' => 'select',
                'label' => 'Taille',
                'global' => ScopedAttributeInterface::SCOPE_GLOBAL,
                'user_defined' => true,
                'required' => false,
                'visible_on_front' => false,
                'apply_to' => 'simple,virtual,configurable',
                'group' => 'General',
                'sort_order' => 60,
            ]);
        }
        if (!$eavSetup->getAttributeId($entity, 'marwa_materials')) {
            $eavSetup->addAttribute($entity, 'marwa_materials', [
                'type' => 'text',
                'input' => 'textarea',
                'label' => 'Matières',
                'global' => ScopedAttributeInterface::SCOPE_STORE,
                'user_defined' => true,
                'required' => false,
                'wysiwyg_enabled' => true,
                'is_html_allowed_on_front' => true,
                'visible_on_front' => false,
                'group' => 'Content',
                'sort_order' => 30,
            ]);
        }

        $swatch = [
            'color' => ['swatch_input_type' => 'visual', 'update_product_preview_image' => '1', 'use_product_image_for_swatch' => '0'],
            'size' => ['swatch_input_type' => 'text', 'update_product_preview_image' => '0', 'use_product_image_for_swatch' => '0'],
        ];
        foreach ($swatch as $code => $data) {
            $eavSetup->updateAttribute($entity, $code, [
                'frontend_input' => 'select',
                'is_global' => ScopedAttributeInterface::SCOPE_GLOBAL,
                'is_filterable' => 1,
                'is_filterable_in_search' => 1,
                'is_searchable' => 1,
                'used_in_product_listing' => 1,
                'apply_to' => 'simple,virtual,configurable',
                'additional_data' => json_encode($data),
            ]);
        }
        $eavSetup->updateAttribute($entity, 'color', 'frontend_label', 'Couleur');
        $eavSetup->updateAttribute($entity, 'size', 'frontend_label', 'Taille');

        // Every attribute set gets the three attributes in its "General" / "Content" group.
        foreach ($eavSetup->getAllAttributeSetIds($entity) as $setId) {
            $general = $eavSetup->getAttributeGroupId($entity, $setId, 'General')
                ?: $eavSetup->getDefaultAttributeGroupId($entity, $setId);
            $eavSetup->addAttributeToGroup($entity, $setId, $general, 'color', 50);
            $eavSetup->addAttributeToGroup($entity, $setId, $general, 'size', 60);
            $content = $eavSetup->getAttributeGroup($entity, $setId, 'Content', 'attribute_group_id') ?: $general;
            $eavSetup->addAttributeToGroup($entity, $setId, $content, 'marwa_materials', 30);
        }

        $this->moduleDataSetup->getConnection()->endSetup();
        return $this;
    }

    public static function getDependencies(): array
    {
        return [];
    }

    public function getAliases(): array
    {
        return [];
    }
}
