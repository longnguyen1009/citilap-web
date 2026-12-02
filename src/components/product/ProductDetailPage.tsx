import { Suspense } from "react";
import { businessProfile } from "@/config/business-profile";
import { variantSpecs } from '@/lib/variant-presentation';
import { categoryAncestors } from '@/lib/category-paths';
import { productHref } from '@/lib/product-paths';
import { formatShortWarrantyBadge } from '@/contracts/cms/product-studio';
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ChevronRight,
} from "lucide-react";
import ProductCard from "@/components/product/ProductCard";
import ProductDescriptionArticle from "@/components/product/ProductDescriptionArticle";
import ProductFaqAccordion from "@/components/product/ProductFaqAccordion";
import ProductSideShowrooms from "@/components/product/ProductSideShowrooms";
import ProductShippingCommitment from "@/components/product/ProductShippingCommitment";
import ProductPromoBanners from "@/components/product/ProductPromoBanners";
import ProductHeroSection from "@/components/product/ProductHeroSection";
import RecentlyViewedSection from "@/components/product/RecentlyViewedSection";
import InspectionReports from "@/components/product/InspectionReports";
import { ProductReviewsSection } from "@/components/product/ProductReviewsSection";
import { ProductSpecsSidebarCard } from "@/components/product/ProductSpecsSidebarCard";
import { resolveConditionMeta } from "@/components/ui/ConditionBadge";
import { sanitizeHtml } from "@/lib/sanitize-html";
import {
  cleanSeoDescription,
  formatSeoTitle,
  formatSeoTitleString,
  generateBreadcrumbJsonLd,
  generateFaqJsonLd,
  generateProductJsonLd,
  serializeJsonLd,
} from "@/lib/seo-helpers";
import {
  getPublishedNavigation,
  getPublishedStudio,
  getStorefrontSettings,
  getCachedProductPublication,
  getCachedProductDetail,
  getCachedPricingContext,
  getCachedProductReviews,
  getCachedRelatedProducts,
  getCachedProductConfigSiblings,
  getCachedHomepageCatalog,
} from "@/server/services/storefront-cms.service";
import { resolveProductFaqs } from "@/lib/product-faqs";
import {
  calculateEffectivePrice,
  applyPricingToHomepageProducts,
  type PriceEvaluationContext,
} from "@/server/services/pricing.service";
import { RelatedProductsSkeleton } from "@/components/ui/SectionSkeletons";

export interface ProductPageProps {
  namespace?: string;
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({
  params,
  searchParams,
}: ProductPageProps): Promise<Metadata> {
  const { id } = await params;
  const query = await searchParams;

  const skuParam =
    typeof query.sku === "string"
      ? query.sku
      : typeof query.variant === "string"
      ? query.variant
      : undefined;

  const pub = await getCachedProductPublication(id);
  if (
    pub.kind === "NOT_FOUND" ||
    pub.kind === "DELETED" ||
    pub.kind === "CMS_NOT_PUBLIC" ||
    pub.kind === "LEGACY_INACTIVE"
  ) {
    return {
      title: formatSeoTitle("Không tìm thấy sản phẩm"),
      description: "Sản phẩm bạn đang tìm kiếm không tồn tại hoặc đã ngừng kinh doanh tại CitiLap.",
      robots: { index: false, follow: false },
    };
  }

  const resolvedSlug = pub.slug;
  const [product, studio] = await Promise.all([
    getCachedProductDetail(resolvedSlug, skuParam),
    pub.kind === "CMS_PUBLISHED" ? getPublishedStudio(resolvedSlug) : Promise.resolve(null),
  ]);
  if (!product) {
    return {
      title: formatSeoTitle("Không tìm thấy sản phẩm"),
      description: "Sản phẩm bạn đang tìm kiếm không tồn tại hoặc đã ngừng kinh doanh tại CitiLap.",
      robots: { index: false, follow: false },
    };
  }
  const metadataVariant = studio?.variants.find(v => v.sku === skuParam || v.id === skuParam) || (!skuParam ? studio?.variants[0] : undefined);
  const displayName = metadataVariant?.options?.productName?.trim() || product.variants.find(v => v.id === product.selectedVariantId)?.options?.productName?.trim() || studio?.name || product.name;
  const primaryImage = studio?.media.find((item) => item.kind === "IMAGE")?.url || product.primaryImageUrl;
  const rawTitle = studio?.seoTitle || product.seoTitle || displayName;
  const titleString = formatSeoTitleString(rawTitle);
  const priceSummary = product.price > 0 ? `Giá ${product.price.toLocaleString("vi-VN")}đ` : "Liên hệ báo giá";
  const specSummary = [product.specs.cpu, product.specs.ram, product.specs.ssd, product.specs.gpu].filter(Boolean).join(", ");
  const fallbackDesc = `${displayName}${specSummary ? ` (${specSummary})` : ""} chính hãng & tuyển chọn tại CitiLap. ${priceSummary}, ${product.conditionLabel}, bảo hành ${product.warranty}, lỗi 1 đổi 1 trong 7 ngày.`;
  const rawDesc =
    studio?.seoDescription ||
    product.seoDescription ||
    studio?.description ||
    product.shortDescription;
  const description = cleanSeoDescription(rawDesc, fallbackDesc);

  const canonicalUrl = `${businessProfile.canonicalSiteUrl}` + productHref({ slug: product.canonicalSlug, template: studio?.template, kind: /phu-kien|linh-kien/.test(product.categorySlug || '') ? 'ACCESSORY' : 'LAPTOP' });
  const isHidden = String(studio?.availability || '') === 'HIDDEN';
  const absoluteOgImage = primaryImage
    ? (/^https?:\/\//i.test(primaryImage) ? primaryImage : `${businessProfile.canonicalSiteUrl}${primaryImage.startsWith('/') ? '' : '/'}${primaryImage}`)
    : `${businessProfile.canonicalSiteUrl}${businessProfile.bannerAsset}`;

  return {
    title: formatSeoTitle(rawTitle),
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: {
      index: !isHidden,
      follow: true,
    },
    openGraph: {
      title: titleString,
      description,
      url: canonicalUrl,
      type: "website",
      siteName: businessProfile.brandName,
      locale: "vi_VN",
      images: [{ url: absoluteOgImage, alt: displayName }],
    },
    twitter: {
      card: "summary_large_image",
      title: titleString,
      description,
      images: [absoluteOgImage],
    },
  };
}

export default async function ProductDetailPage({
  params,
  searchParams,
  namespace = 'laptop',
}: ProductPageProps) {
  const { id } = await params;
  const query = await searchParams;

  const skuParam =
    typeof query.sku === "string"
      ? query.sku
      : typeof query.variant === "string"
      ? query.variant
      : undefined;

  const evaluatedAt = new Date();
  const [navigation, settings, pricingContext, pub] = await Promise.all([
    getPublishedNavigation(),
    getStorefrontSettings(),
    getCachedPricingContext(),
    getCachedProductPublication(id),
  ]);

  // =========================================================================
  // CASE 2: CATALOG / STUDIO PRODUCT THỰC TẾ
  // =========================================================================
  if (
    pub.kind === "NOT_FOUND" ||
    pub.kind === "DELETED" ||
    pub.kind === "CMS_NOT_PUBLIC" ||
    pub.kind === "LEGACY_INACTIVE"
  ) {
    notFound();
  }

  const resolvedSlug = pub.slug;
  const [product, studio] = await Promise.all([
    getCachedProductDetail(resolvedSlug, skuParam),
    pub.kind === "CMS_PUBLISHED" ? getPublishedStudio(resolvedSlug) : Promise.resolve(null),
  ]);
  if (!product) {
    notFound();
  }

  const rawLinkedConfigs = await getCachedProductConfigSiblings(product.id);
  const shortConditionBadgeMap: Record<string, string> = {
    NEW: "New 100%",
    OUTLET: "Outlet",
    LIKE_NEW: "LikeNew",
    USED: "Cũ đẹp",
    REFURBISHED: "Refurbished",
    LIQUIDATION: "Thanh lý",
  };
  const linkedConfigs = rawLinkedConfigs.map((item) => {
    const lp = calculateEffectivePrice(
      item.price,
      item.originalPrice,
      item.isFlashSale,
      true,
      pricingContext,
      evaluatedAt,
      {
        productId: item.productId,
        variantId: item.primaryVariantId || undefined,
        isVariant: Boolean(item.primaryVariantId),
        variantOriginalPrice: item.primaryVariantId ? item.originalPrice : null,
      }
    );
    const condMeta = resolveConditionMeta(item.condition, item.name);
    return {
      productId: item.productId,
      href: item.href,
      label: item.label,
      conditionCode: condMeta.code,
      conditionBadge: shortConditionBadgeMap[condMeta.code] || condMeta.label,
      price: lp.effectivePrice,
      originalPrice: lp.compareAtPrice,
      isFlashSale: lp.isOnSale && lp.campaign !== null,
      inStock: item.inStock,
      isCurrent: item.isCurrent,
    };
  });

  const category = navigation?.categories.find(c => c.id === product.categoryId);
  // Breadcrumb gọn: chỉ hiện tối đa 2 cấp danh mục (vd: Laptop Gaming > Lenovo Gaming > Tên sản phẩm)
  const categoryTrail = category && navigation ? categoryAncestors(category, navigation.categories).slice(0, 2) : [];
  const categoryUrl = category?.href || '/phan-loai';
  const canonicalPath = productHref({ slug: resolvedSlug, template: studio?.template, kind: /phu-kien|linh-kien/.test(product.categorySlug || '') ? 'ACCESSORY' : 'LAPTOP' });

  if (id !== resolvedSlug || `/${namespace}/${id}` !== canonicalPath) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) for (const part of Array.isArray(value) ? value : value === undefined ? [] : [value]) search.append(key, part);
    permanentRedirect(canonicalPath + (search.size ? `?${search}` : ''));
  }

  const studioVariant = skuParam ? studio?.variants.find((v) => v.sku === skuParam || v.id === skuParam) : studio?.variants[0];
  if (studio && skuParam && !studioVariant) notFound();

  const studioImages = studio?.media.filter((m): m is typeof m & { url: string } => m.kind === "IMAGE" && Boolean(m.url)) || [];
  const rawGalleryImages = studio && studioImages.length > 0 ? studioImages.map((m) => ({
    url: m.url, alt: m.alt || studio.name, variantId: m.variantId || null,
  })) : product.images;

  const seenGalleryUrls = new Set(rawGalleryImages.map((img) => img.url));
  const extraProductImages = (product.images || []).filter(
    (img) => img.url && !seenGalleryUrls.has(img.url)
  );
  const galleryImages = [...rawGalleryImages, ...extraProductImages];

  const cover = studio
    ? (studioImages.find((m) => (m.variantId && m.variantId === studioVariant?.id) || (studioVariant?.image && m.assetId === studioVariant.image))?.url || studioImages[0]?.url || "")
    : (product.primaryImageUrl || "");

  const displayName = studioVariant?.options?.productName?.trim() || product.variants.find(v => v.id === product.selectedVariantId)?.options?.productName?.trim() || studio?.name || product.name;
  const selectedVariant = product.variants.find((v) => v.id === product.selectedVariantId) || null;
  const isVariant = Boolean(studioVariant || selectedVariant);
  const activeVariant = studioVariant || selectedVariant;
  const rawPrice = activeVariant?.price ?? studio?.price ?? product.price;
  const rawOriginalPrice = isVariant
    ? (activeVariant?.originalPrice ?? null)
    : (studio?.originalPrice ?? product.originalPrice ?? null);
  const isFlashSale = Boolean(studio?.isFlashSale ?? product.isFlashSale);

  const pricing = calculateEffectivePrice(
    rawPrice,
    rawOriginalPrice,
    isFlashSale,
    true,
    pricingContext,
    evaluatedAt,
    {
      productId: product.id,
      variantId: activeVariant?.id,
      isVariant,
      variantOriginalPrice: isVariant ? rawOriginalPrice : null,
    }
  );

  const displayPrice = pricing.effectivePrice;
  const displayOriginalPrice = pricing.compareAtPrice;

  const conditionLabelMap: Record<string, string> = {
    NEW: "Mới 100%",
    OUTLET: "New Outlet",
    LIKE_NEW: "Like New (99%)",
    USED: "Đã qua sử dụng",
    REFURBISHED: "Refurbished",
    LIQUIDATION: "Hàng thanh lý",
  };
  const resolveDisplayConditionLabel = (rawCond?: string | null, fallbackTitle?: string) => {
    const meta = resolveConditionMeta(rawCond, fallbackTitle || displayName);
    return conditionLabelMap[meta.code] || meta.label;
  };

  // Build hero variants list
  const heroVariants = studio
    ? studio.variants.map((v) => {
        const vp = calculateEffectivePrice(
          v.price,
          v.originalPrice ?? null,
          isFlashSale,
          true,
          pricingContext,
          evaluatedAt,
          {
            productId: product.id,
            variantId: v.id,
            isVariant: true,
            variantOriginalPrice: v.originalPrice ?? null,
          }
        );
        const vCond = v.condition || studio.condition || product.condition || "NEW";
        const vCpu = v.options?.CPU || v.options?.cpu || studio.specs.find((s) => /^cpu$/i.test(s.key))?.value || product.specs.cpu || null;
        const vDisplay = v.options?.['Màn hình'] || v.options?.display || studio.specs.find((s) => /^(màn hình|display)$/i.test(s.key))?.value || product.specs.display || null;
        const vImg =
          studioImages.find((m) => (m.variantId && m.variantId === v.id) || (v.image && m.assetId === v.image))?.url ||
          (v.image && (v.image.startsWith('/') || v.image.startsWith('http')) ? v.image : undefined);
        return {
          id: v.id,
          sku: v.sku,
          name: v.name || v.sku,
          productName: v.options?.productName?.trim() || studio.name,
          subSpecs: [v.ram, v.storage, v.gpu].filter(Boolean).join(" · "),
          price: vp.effectivePrice,
          originalPrice: vp.compareAtPrice,
          isFlashSale: vp.isOnSale && vp.campaign !== null,
          condition: vCond,
          conditionLabel: resolveDisplayConditionLabel(vCond, v.name || displayName),
          cpu: vCpu,
          ram: v.ram || null,
          storage: v.storage || null,
          gpu: v.gpu || null,
          display: vDisplay,
          color: v.options?.['Màu sắc'] || v.options?.color,
          colorHex: /^#[0-9a-fA-F]{6}$/.test(v.options?.['Mã màu'] || '') ? v.options?.['Mã màu'] : undefined,
          canOrder: ['AVAILABLE', 'PREORDER'].includes(v.availability || studio.availability) && (v.stock === undefined || v.stock === null || v.stock > 0),
          tag: (v.tag || v.options?.tag || '').trim() || undefined,
          image: vImg,
        };
      })
    : product.variants.map((v) => {
        const vp = calculateEffectivePrice(
          v.price,
          v.originalPrice ?? null,
          isFlashSale,
          true,
          pricingContext,
          evaluatedAt,
          {
            productId: product.id,
            variantId: v.id,
            isVariant: true,
            variantOriginalPrice: v.originalPrice ?? null,
          }
        );
        const vCond = v.options?.condition || product.condition || "NEW";
        return {
          id: v.id,
          sku: v.sku || v.id,
          name: v.name,
          productName: v.options?.productName?.trim() || product.name,
          subSpecs: [v.ram, v.storage, v.gpu].filter(Boolean).join(" · "),
          price: vp.effectivePrice,
          originalPrice: vp.compareAtPrice,
          isFlashSale: vp.isOnSale && vp.campaign !== null,
          condition: vCond,
          conditionLabel: resolveDisplayConditionLabel(vCond, v.name || displayName),
          cpu: v.cpu || product.specs.cpu || null,
          ram: v.ram || null,
          storage: v.storage || null,
          gpu: v.gpu || null,
          display: v.display || product.specs.display || null,
          color: v.options?.['Màu sắc'] || v.options?.color,
          tag: v.options?.tag || undefined,
        };
      });

  // Color is part of each authored SKU; pricing comes from that variant.
  const heroColors: never[] = [];
  const rawConditionCode = studioVariant?.condition || selectedVariant?.options?.condition || studio?.condition || product.condition || "NEW";
  const resolvedConditionMeta = resolveConditionMeta(rawConditionCode, displayName);
  const activeConditionCode = resolvedConditionMeta.code === "OUTLET" ? "NEW" : resolvedConditionMeta.code;
  const activeConditionLabel = resolveDisplayConditionLabel(rawConditionCode, displayName);
  const activeSku = studioVariant?.sku || selectedVariant?.sku || undefined;
  const activeVariantId = studioVariant?.id || selectedVariant?.id || undefined;
  const fallbackWarrantyMonths = activeConditionCode && activeConditionCode !== 'NEW' ? 3 : 6;
  const effectiveWarrantyMonths = studio?.warrantyMonths || fallbackWarrantyMonths;

  const defaultWarrantyName = studio
    ? (studio.warrantyType === 'BRAND'
        ? `Bảo hành Chính hãng ${effectiveWarrantyMonths} tháng`
        : `Bảo hành ${effectiveWarrantyMonths} tháng tại CitiLap`)
    : (product.warranty || `Bảo hành ${effectiveWarrantyMonths} tháng tại CitiLap`);
  const heroWarranties = (studio?.warranties?.length ? studio.warranties : [{
    name: defaultWarrantyName,
    description: studio?.warrantyType === 'BRAND'
      ? `Bảo hành chính hãng ${effectiveWarrantyMonths} tháng trên toàn quốc, hỗ trợ phần mềm trọn đời tại CitiLap.`
      : `Bảo hành phần cứng ${effectiveWarrantyMonths} tháng tại CitiLap, lỗi 1 đổi 1 trong 7 ngày đầu tiên.`,
    adjustment: 0,
    recommended: true,
  }]).map(w => ({id:w.name,name:w.name,desc:w.description,priceDiff:w.adjustment,isDefault:w.recommended}));
  const manualRelatedIds = (studio?.relatedProductIds || []).filter((rid) => rid && rid !== product.id);
  const isCurrentAccessory =
    studio?.template === 'ACCESSORY' ||
    /phu-kien|linh-kien/.test(product.categorySlug || '');

  const manualAccessoryIds = studio?.accessoryProductIds || [];
  const [accessoriesRaw, approvedReviews, fallbackCatalog] = await Promise.all([
    Promise.all(
      manualAccessoryIds.map(async (accessoryId) => {
        const publication = await getCachedProductPublication(accessoryId, 'id');
        if (publication.kind !== 'CMS_PUBLISHED' && publication.kind !== 'LEGACY_ACTIVE') return null;
        const [accessory, authored] = await Promise.all([
          getCachedProductDetail(publication.slug),
          publication.kind === 'CMS_PUBLISHED' ? getPublishedStudio(publication.slug) : Promise.resolve(null),
        ]);
        if (!accessory || (authored && !authored.canOrder)) return null;
        const variant = authored?.variants[0] || accessory.variants[0];
        const availability = authored?.variants[0]?.availability || authored?.availability;
        if (availability && !['AVAILABLE', 'PREORDER'].includes(availability)) return null;
        const resolved = calculateEffectivePrice(
          variant?.price ?? authored?.price ?? accessory.price,
          variant?.originalPrice ?? authored?.originalPrice ?? accessory.originalPrice,
          Boolean(authored?.isFlashSale ?? accessory.isFlashSale),
          true,
          pricingContext,
          evaluatedAt,
          { productId: accessory.id, variantId: variant?.id, isVariant: !!variant, variantOriginalPrice: variant?.originalPrice ?? null }
        );
        return {
          id: accessory.id,
          variantId: variant?.id,
          name: authored?.name || accessory.name,
          image: authored?.media.find((m) => m.kind === 'IMAGE')?.url || accessory.primaryImageUrl || '/images/placeholder-laptop.svg',
          salePrice: resolved.effectivePrice,
          originalPrice: resolved.compareAtPrice || resolved.effectivePrice,
        };
      })
    ),
    getCachedProductReviews([displayName, product.name]),
    manualAccessoryIds.length === 0 && !isCurrentAccessory
      ? getCachedHomepageCatalog().catch(() => null)
      : Promise.resolve(null),
  ]);
  const manualAccessories = accessoriesRaw.filter((item): item is NonNullable<typeof item> => item !== null);
  const accessories =
    manualAccessories.length > 0
      ? manualAccessories
      : (fallbackCatalog?.accessories || [])
          .filter((item) => item.id !== product.id && Number(item.price) > 0 && item.availability !== 'UNAVAILABLE' && (item.stock === undefined || item.stock === null || item.stock > 0))
          .slice(0, 3)
          .map((item) => ({
            id: item.id,
            variantId: item.variantId,
            name: item.name,
            slug: item.slug,
            image: item.image || '/images/placeholder-laptop.svg',
            salePrice: Number(item.price) || 0,
            originalPrice: Number(item.originalPrice || item.oldPrice || item.price) || 0,
          }));

  // Sanitize description
  const safeDescription = sanitizeHtml(
    studio ? (studio.contentHtml || studio.description) : (product.contentHtml || product.description || "")
  );

  const isMeaningfulSpecValue = (val?: string | null): val is string => {
    if (!val) return false;
    const t = val.trim();
    if (!t) return false;
    return !/^(n\/a|đang cập nhật|chưa cập nhật|null|undefined)$/i.test(t);
  };

  const rawStructuredSpecs: Array<{ key: string; value: string }> = (studio
    ? studio.specs.map((s) => ({ key: s.key.trim(), value: s.value.trim() }))
    : product.fullSpecs.flatMap((g) => g.items.map((item) => ({ key: item.label.trim(), value: item.value.trim() })))
  ).filter((s) => s.key && isMeaningfulSpecValue(s.value));

  const structuredSpecs: Array<{ key: string; value: string }> = [...rawStructuredSpecs];
  const upsertStructuredSpec = (pattern: RegExp, defaultKey: string, val?: string | null) => {
    if (!isMeaningfulSpecValue(val) || val.trim() === '-') return;
    const idx = structuredSpecs.findIndex((s) => pattern.test(s.key.trim()));
    if (idx >= 0) {
      if (structuredSpecs[idx].value === '-' || val.trim().length >= structuredSpecs[idx].value.length) {
        structuredSpecs[idx] = { ...structuredSpecs[idx], value: val.trim() };
      }
    } else {
      structuredSpecs.push({ key: defaultKey, value: val.trim() });
    }
  };

  if (studioVariant || selectedVariant) {
    const vCpu = studioVariant?.options?.CPU || studioVariant?.options?.cpu || selectedVariant?.cpu || product.specs.cpu;
    const vRam = studioVariant?.ram || selectedVariant?.ram || product.specs.ram;
    const vStorage = studioVariant?.storage || selectedVariant?.storage || product.specs.ssd;
    const vGpu = studioVariant?.gpu || selectedVariant?.gpu || product.specs.gpu;
    const vDisplay = studioVariant?.options?.['Màn hình'] || studioVariant?.options?.display || selectedVariant?.display || product.specs.display;
    const vCondCode = studioVariant?.condition || selectedVariant?.options?.condition || studio?.condition || product.condition || "NEW";
    const vCondLabel = resolveDisplayConditionLabel(vCondCode, displayName);
    const vSku = studioVariant?.sku || selectedVariant?.sku;

    upsertStructuredSpec(/^(cpu|bộ xử lý|vi xử lý|model cpu)$/i, "CPU", vCpu);
    upsertStructuredSpec(/^(ram|dung lượng ram)$/i, "RAM", vRam);
    upsertStructuredSpec(/^(ssd|ổ cứng|storage|dung lượng ổ cứng)$/i, "Ổ cứng", vStorage);
    upsertStructuredSpec(/^(gpu|card màn hình|card đồ họa|vga|đồ họa|card đồ họa \(gpu\))$/i, "Card màn hình", vGpu);
    upsertStructuredSpec(/^(độ phân giải|màn hình|display|thông số màn hình)$/i, "Độ phân giải", vDisplay);
    upsertStructuredSpec(/^(tình trạng|tình trạng máy|condition)$/i, "Tình trạng", vCondLabel);
    upsertStructuredSpec(/^(sku|mã sku|sku phiên bản)$/i, "SKU", vSku);
  }

  structuredSpecs.splice(0, structuredSpecs.length, ...variantSpecs(structuredSpecs, studioVariant?.options || selectedVariant?.options));

  const findSpecVal = (pattern: RegExp) =>
    structuredSpecs.find((s) => pattern.test(s.key))?.value;

  const rawModelCandidate = (
    product.model ||
    findSpecVal(/^(model|mã\s*model|mã\s*máy|part\s*number|model\s*\/\s*mã\s*máy)$/i) ||
    ""
  ).trim();
  const isYearOnlyModel = /^(19|20)\d{2}$/.test(rawModelCandidate);
  const resolvedModelCode = isYearOnlyModel ? "" : rawModelCandidate;
  const resolvedProductionYear =
    findSpecVal(/^(năm\s*sản\s*xuất|năm\s*ra\s*mắt|năm\s*sx|release\s*year|year)$/i) ||
    (isYearOnlyModel ? rawModelCandidate : "");

  const heroKeySpecs = [
    { key: "cpu", label: "CPU", value: studioVariant?.options?.CPU || studioVariant?.options?.cpu || selectedVariant?.cpu || product.specs.cpu || findSpecVal(/^(cpu|bộ xử lý|vi xử lý|model cpu)$/i) },
    { key: "gpu", label: "GPU", value: studioVariant?.gpu || selectedVariant?.gpu || product.specs.gpu || findSpecVal(/^(gpu|card đồ họa|vga|đồ họa|card đồ họa \(gpu\))$/i) },
    { key: "ram", label: "RAM", value: studioVariant?.ram || selectedVariant?.ram || product.specs.ram || findSpecVal(/^(ram|dung lượng ram)$/i) },
    { key: "storage", label: "Ổ cứng", value: studioVariant?.storage || selectedVariant?.storage || product.specs.ssd || findSpecVal(/^(ssd|ổ cứng|storage|dung lượng ổ cứng)$/i) },
    { key: "display", label: "Màn hình", value: studioVariant?.options?.['Màn hình'] || studioVariant?.options?.display || selectedVariant?.display || product.specs.display || findSpecVal(/^(màn hình|display|thông số màn hình)$/i) },
    { key: "extra", label: "Pin / Trọng lượng", value: [findSpecVal(/^(pin|dung lượng pin|battery)$/i), findSpecVal(/^(trọng lượng|khối lượng|weight)$/i)].filter(isMeaningfulSpecValue).join(" · ") },
  ].filter((item): item is { key: string; label: string; value: string } => isMeaningfulSpecValue(item.value));

  const canOrderProduct = studio ? studio.canOrder : true;
  const isProductInStock = (product.stock ?? 0) > 0;
  const activeAvailability =
    studioVariant?.availability ||
    studio?.availability ||
    (isProductInStock ? "AVAILABLE" : "OUT_OF_STOCK");

  const seoFallbackText = `${displayName} (${activeConditionLabel}) chính hãng tại CitiLap. ${displayPrice > 0 ? `Giá ${displayPrice.toLocaleString("vi-VN")}đ.` : "Liên hệ báo giá."}`;
  const seoDescriptionText = cleanSeoDescription(
    studio?.seoDescription ||
      product.seoDescription ||
      studio?.description ||
      product.shortDescription,
    seoFallbackText
  );

  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: "Trang chủ", href: "/" },
    ...categoryTrail.map((c) => ({ name: c.name, href: c.href })),
    { name: displayName, href: canonicalPath },
  ]);
  const resolvedFaqs = resolveProductFaqs(studio?.faqs);
  const faqJsonLd = generateFaqJsonLd(resolvedFaqs);

  const productJsonLd = generateProductJsonLd({
    id: product.id,
    name: displayName,
    description: seoDescriptionText,
    canonicalPath,
    images: galleryImages.map((img) => img.url).filter(Boolean),
    sku: activeSku || product.id,
    modelCode:
      product.model ||
      findSpecVal(/model|mã/i) ||
      undefined,
    brand: studio?.brand || product.brand || undefined,
    categoryName: category?.name || product.category || undefined,
    condition: activeConditionCode,
    price: displayPrice,
    availability: activeAvailability,
    canOrder: canOrderProduct,
    inStock: isProductInStock,
    specs: structuredSpecs,
    reviews: approvedReviews,
  });

  const recentlyViewedItem = {
    id: product.id,
    slug: resolvedSlug,
    sku: activeSku,
    variantId: activeVariantId,
    href: canonicalPath,
    template: studio?.template,
    name: displayName,
    price: displayPrice,
    originalPrice: displayOriginalPrice,
    image: cover || "/images/placeholder-laptop.svg",
    brand: studio?.brand || product.brand || undefined,
    condition: activeConditionCode,
    warranty: formatShortWarrantyBadge(
      studio?.warrantyType,
      studio?.warrantyMonths,
      heroWarranties.find((w) => w.isDefault)?.name ||
        heroWarranties[0]?.name ||
        product.warranty ||
        null,
      activeConditionCode
    ),
    availability: activeAvailability,
    stock: product.stock ?? 0,
    specs: {
      cpu: findSpecVal(/cpu|vi xử lý|processor/i),
      ram: studioVariant?.ram || selectedVariant?.ram || findSpecVal(/\bram\b/i),
      ssd: studioVariant?.storage || selectedVariant?.storage || findSpecVal(/ổ cứng|ssd|storage/i),
      gpu: studioVariant?.gpu || selectedVariant?.gpu || findSpecVal(/gpu|card|đồ họa|vga/i),
      display: findSpecVal(/màn hình|display/i),
    },
  };

  return (
    <div className="bg-[#f8fafc] min-h-screen pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-20">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(productJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd) }}
        />
      )}

      {/* Breadcrumb Navigation */}
      <nav aria-label="Đường dẫn trang" className="bg-white border-b border-gray-200">
        <div className="w-full min-w-0 mx-auto max-w-[1370px] px-3 md:px-4">
          <ol className="flex items-center text-xs sm:text-sm text-gray-500 py-0.5 font-medium overflow-x-auto overscroll-x-contain whitespace-nowrap hide-scrollbar">
            <li className="shrink-0">
              <Link prefetch={false} href="/" className="inline-flex min-h-11 items-center hover:text-blue-600 transition">
                Trang chủ
              </Link>
            </li>
            {categoryTrail.map((c, idx) => {
              const isLastCat = idx === categoryTrail.length - 1;
              return (
                <li key={c.id} className={`${isLastCat ? "flex" : "hidden sm:flex"} items-center shrink-0`}>
                  <ChevronRight className="w-3.5 h-3.5 mx-1 sm:mx-1.5 text-gray-400 shrink-0" aria-hidden="true" />
                  <Link prefetch={false} href={c.href} className="inline-flex min-h-11 items-center hover:text-blue-600 transition">{c.name}</Link>
                </li>
              );
            })}
            <li className="flex items-center min-w-0">
              <ChevronRight className="w-3.5 h-3.5 mx-1 sm:mx-1.5 text-gray-400 shrink-0" aria-hidden="true" />
              <span className="py-1.5 text-gray-900 font-semibold truncate max-w-[180px] sm:max-w-md" aria-current="page">
                {displayName}
              </span>
            </li>
          </ol>
        </div>
      </nav>

      {/* Main Content Container */}
      <div className="w-full min-w-0 mx-auto max-w-[1370px] px-3 md:px-4 mt-3 sm:mt-5">
        {/* 1. TOP HERO SECTION: GALLERY, BADGES, DEAL COMBO, PURCHASING, CARDS 365 */}
        <ProductHeroSection
          key={product.id}
          productId={product.id}
          productSlug={product.slug}
          productName={displayName}
          modelCode={resolvedModelCode}
          productionYear={resolvedProductionYear}
          brandName={(studio?.brand || product.brand || '').trim()}
          keySpecs={heroKeySpecs}
          images={galleryImages}
          coverImage={cover}
          discountBadge={studio ? undefined : product.discount}
          conditionLabel={activeConditionLabel}
          basePrice={displayPrice}
          baseOriginalPrice={displayOriginalPrice}
          variants={heroVariants}
          linkedConfigs={linkedConfigs}
          selectedSku={skuParam}
          colors={heroColors}
          warranties={heroWarranties}
          phone={settings?.storePhone}
          settings={settings}
          accessories={accessories}
          gifts={studio?.gifts || []}
          canOrder={studio ? studio.canOrder : true}
          reviewCount={approvedReviews.length}
          averageRating={approvedReviews.length ? (approvedReviews.reduce((sum, review) => sum + review.rating, 0) / approvedReviews.length).toFixed(1) : "0.0"}
          hasSpecs={structuredSpecs.length > 0}
        />

        {/* 2. MIDDLE SECTION: SPECIFICATIONS, CONTENT, FAQ, SHOWROOMS & REVIEWS */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6 mb-10" aria-label="Chi tiết sản phẩm">
          {/* Cột trái (Col 8): Đánh giá chi tiết -> FAQ -> Đánh giá từ khách hàng */}
          <div className="lg:col-span-8 min-w-0 space-y-6">
            {/* Đánh giá chi tiết */}
            <ProductDescriptionArticle
              safeDescription={safeDescription}
              productName={displayName}
            />

            {/* Hồ sơ kiểm định từng máy (nếu có biên bản kiểm tra công khai) */}
            <InspectionReports productId={product.id} variantId={activeVariantId || null} />

            {/* Câu hỏi thường gặp FAQ */}
            <ProductFaqAccordion faqs={resolvedFaqs} productName={displayName} />

            {/* Đánh giá từ khách hàng */}
            <div id="danh-gia-khach-hang">
              <ProductReviewsSection
                productName={displayName}
                approvedReviews={approvedReviews}
                defaultVariantLabel={
                  heroVariants[0]?.name
                    ? `Đã mua bản ${heroVariants[0].name}`
                    : undefined
                }
              />
            </div>
          </div>

          {/* Cột phải (Col 4): Thông số kỹ thuật -> Showroom -> Vận chuyển -> Banners */}
          <div className="lg:col-span-4 min-w-0 space-y-6">
            {/* Thông số kỹ thuật */}
            <section id="thong-so-ky-thuat">
              <ProductSpecsSidebarCard
                key={product.id}
                productName={displayName}
                specs={structuredSpecs.map((spec) => ({
                  label: spec.key,
                  value: spec.value,
                }))}
                sku={activeSku || product.model || undefined}
                warrantyMonths={effectiveWarrantyMonths}
                warrantyText={recentlyViewedItem.warranty}
              />
            </section>

            {/* Hệ thống showroom */}
            <ProductSideShowrooms settings={settings} />

            {/* Chính sách vận chuyển & cam kết */}
            <ProductShippingCommitment items={settings?.productShippingItems} />

            {/* 2 Banner quảng cáo / ưu đãi */}
            <ProductPromoBanners banners={settings?.productBanners} />
          </div>
        </section>

        {/* 3. NỘI DUNG DƯỚI CÙNG: SẢN PHẨM TƯƠNG TỰ (streamed progressively) */}
        <Suspense fallback={<RelatedProductsSkeleton />}>
          <RelatedProductsStream
            productId={product.id}
            categoryId={product.categoryId}
            brandId={product.brandId}
            manualRelatedIds={manualRelatedIds}
            pricingContext={pricingContext}
            evaluatedAt={evaluatedAt}
            categorySlug={product.categorySlug}
            categoryUrl={categoryUrl}
          />
        </Suspense>

        {/* 4. SẢN PHẨM VỪA XEM */}
        <RecentlyViewedSection currentProduct={recentlyViewedItem} maxDisplay={5} />
      </div>
    </div>
  );
}

async function RelatedProductsStream({
  productId,
  categoryId,
  brandId,
  manualRelatedIds,
  pricingContext,
  evaluatedAt,
  categorySlug,
  categoryUrl,
}: {
  productId: string;
  categoryId: string | null | undefined;
  brandId: string | null | undefined;
  manualRelatedIds: string[];
  pricingContext: PriceEvaluationContext;
  evaluatedAt: Date;
  categorySlug?: string | null;
  categoryUrl: string;
}) {
  const rawRelatedProducts = await getCachedRelatedProducts(
    productId,
    categoryId,
    brandId,
    5,
    manualRelatedIds,
  );
  const relatedProducts = applyPricingToHomepageProducts(rawRelatedProducts, pricingContext, evaluatedAt);
  if (relatedProducts.length === 0) return null;

  return (
    <section className="mt-10 md:mt-12 progressive-reveal" aria-label="Sản phẩm tương tự">
      <div className="flex items-center justify-between gap-3 mb-4 md:mb-6">
        <div className="min-w-0">
          <h2 className="text-[16px] sm:text-[18px] lg:text-[22px] font-black text-gray-900 uppercase tracking-tight">
            Sản phẩm tương tự
          </h2>
          <p className="text-xs text-gray-500 line-clamp-1 sm:line-clamp-none">
            Các mẫu laptop cùng phân khúc và danh mục được quan tâm nhiều
          </p>
        </div>
        {categorySlug && (
          <Link prefetch={false}
            href={categoryUrl}
            className="inline-flex min-h-11 items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800 transition shrink-0 whitespace-nowrap"
          >
            Xem tất cả <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 md:gap-3 lg:gap-4">
        {relatedProducts.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </section>
  );
}
