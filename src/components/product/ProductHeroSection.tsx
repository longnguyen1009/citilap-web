"use client";

import { lazy, Suspense, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from 'next/navigation';
import {
  Check,
  Flame,
  Gift,
  Phone,
  ShoppingCart,
  CreditCard,
  ShieldCheck,
  ArrowRight,
  Heart,
  Scale,
  ChevronDown,
} from "lucide-react";
import { useCart } from "@/context/CartContext";
import { useOptionalWishlist } from "@/context/WishlistContext";
import { useOptionalCompare } from "@/context/CompareContext";
import { businessProfile } from "@/config/business-profile";
import ProductGallery from "./ProductGallery";
import ProductTrustBadges from "./ProductTrustBadges";
import ProductAccessoriesCombo, {
  type AccessoryItem,
} from "./ProductAccessoriesCombo";
import ProductFloatingBar from "./ProductFloatingBar";
import type { PublicStorefrontSettings } from '@/contracts/cms/settings';
import { BrandLogo } from '@/components/ui/BrandLogo';

const ProductQuickCheckoutModal = lazy(() => import("./ProductQuickCheckoutModal"));
const InstallmentCalculatorModal = lazy(() => import("./InstallmentCalculatorModal"));

export interface HeroVariantItem {
  productName?: string;
  id: string;
  sku: string;
  name: string;
  subSpecs?: string;
  price: number;
  originalPrice?: number | null;
  isFlashSale?: boolean;
  tag?: string;
  condition?: string;
  conditionLabel?: string;
  cpu?: string | null;
  ram?: string | null;
  storage?: string | null;
  gpu?: string | null;
  display?: string | null;
  canOrder?: boolean;
  color?: string;
  colorHex?: string;
  image?: string;
}

export interface HeroColorItem {
  id: string;
  name: string;
  hex: string;
  priceDiff: number;
  previewImg?: string;
}

export interface HeroWarrantyItem {
  id: string;
  name: string;
  desc?: string;
  priceDiff: number;
  tag?: string;
  isDefault?: boolean;
}

export interface HeroLinkedConfigItem {
  productId: string;
  href: string;
  label: string;
  conditionCode: string;
  conditionBadge: string;
  price: number;
  originalPrice?: number | null;
  isFlashSale?: boolean;
  inStock: boolean;
  isCurrent: boolean;
}

export interface HeroKeySpecItem {
  key: string;
  label: string;
  value: string;
}

export interface ProductHeroSectionProps {
  productId: string;
  productSlug: string;
  productName: string;
  modelCode: string;
  productionYear?: string;
  brandName: string;
  keySpecs?: HeroKeySpecItem[];
  images: Array<{ url: string; alt?: string | null; isPrimary?: boolean; variantId?: string | null }>;
  coverImage: string;
  discountBadge?: string;
  conditionLabel?: string;
  basePrice: number;
  baseOriginalPrice?: number | null;
  variants: HeroVariantItem[];
  linkedConfigs?: HeroLinkedConfigItem[];
  selectedSku?: string;
  colors?: HeroColorItem[];
  warranties?: HeroWarrantyItem[];
  phone?: string;
  canOrder?: boolean;
  accessories?: AccessoryItem[];
  gifts?: string[];
  settings?: PublicStorefrontSettings | null;
  reviewCount?: number;
  averageRating?: string;
  hasSpecs?: boolean;
}

export default function ProductHeroSection({
  productId,
  productSlug,
  productName,
  modelCode,
  productionYear,
  brandName,
  images,
  coverImage,
  discountBadge,
  conditionLabel = "Mới 100% Fullbox",
  basePrice,
  baseOriginalPrice,
  variants,
  linkedConfigs = [],
  selectedSku,
  colors = [],
  warranties = [],
  phone = businessProfile.displayPhone,
  canOrder = true,
  accessories = [],
  gifts = [],
  settings,
  reviewCount = 0,
  averageRating = "0.0",
  hasSpecs = true,
}: ProductHeroSectionProps) {
  const router = useRouter();
  const { addToCart } = useCart();
  const wishlistCtx = useOptionalWishlist();
  const compareCtx = useOptionalCompare();
  const isLiked = wishlistCtx?.isInWishlist(productId) ?? false;
  const isInCompare = compareCtx?.isInCompare(productId) ?? false;
  const primaryBuyActionRef = useRef<HTMLDivElement>(null);

  // 1. Variant state (component is keyed by product.id in ProductDetailPage)
  const initialVariant =
    variants.find((v) => v.sku === selectedSku || v.id === selectedSku) ||
    variants[0] ||
    null;
  const [selectedVariant, setSelectedVariant] = useState<HeroVariantItem | null>(initialVariant);
  const [showAllVariants, setShowAllVariants] = useState(false);
  const hiddenVariantCount = variants.filter((item, index) => index >= 6 && item.id !== selectedVariant?.id).length;
  const visibleLinkedConfigs = (() => {
    if (linkedConfigs.length <= 9) return linkedConfigs;
    const currentIdx = linkedConfigs.findIndex((item) => item.isCurrent);
    if (currentIdx < 0) return linkedConfigs.slice(0, 9);
    const start = Math.max(0, Math.min(currentIdx - 4, linkedConfigs.length - 9));
    return linkedConfigs.slice(start, start + 9);
  })();
  const selectedProductName = selectedVariant?.productName || productName;

  // 2. Color state
  const [selectedColorIndex, setSelectedColorIndex] = useState(0);
  const variantColors: HeroColorItem[] = variants.filter(v => v.color).filter((v,index,list) => list.findIndex(item => item.color === v.color) === index).map(v => ({id:v.id,name:v.color!,hex:v.colorHex || '#94a3b8',priceDiff:0}));
  const colorOptions = variantColors.length ? variantColors : colors;
  const selectedColor = variantColors.length ? colorOptions.find(color => color.name === selectedVariant?.color) || null : colorOptions[selectedColorIndex] || null;

  // 3. Warranty state
  const [selectedWarrantyIndex, setSelectedWarrantyIndex] = useState(() => {
    const defaultIdx = warranties.findIndex((w) => w.isDefault);
    return defaultIdx >= 0 ? defaultIdx : 0;
  });
  const selectedWarranty = warranties.length > 0 ? warranties[selectedWarrantyIndex] : null;

  // 4. Deal accessories state
  const [selectedAccessoryIds, setSelectedAccessoryIds] = useState<string[]>([]);
  const toggleAccessory = (accId: string) => {
    setSelectedAccessoryIds((prev) =>
      prev.includes(accId) ? prev.filter((id) => id !== accId) : [...prev, accId]
    );
  };

  // 5. Modals & Notifications
  const [isQuickCheckoutOpen, setIsQuickCheckoutOpen] = useState(false);
  const [isInstallmentOpen, setIsInstallmentOpen] = useState(false);
  const [cartSuccessMsg, setCartSuccessMsg] = useState("");
  const [dismissedTooltip, setDismissedTooltip] = useState<"wishlist" | "compare" | null>(null);

  // Price calculations
  const variantPrice = selectedVariant?.price ?? basePrice;
  const variantOriginalPrice = selectedVariant ? selectedVariant.originalPrice ?? null : baseOriginalPrice ?? null;
  const colorDiff = selectedColor?.priceDiff ?? 0;
  const warrantyDiff = selectedWarranty?.priceDiff ?? 0;
  const accessoriesTotal = selectedAccessoryIds.reduce((sum, id) => {
    const item = accessories.find((a) => a.id === id);
    return sum + (item?.salePrice ?? 0);
  }, 0);

  const totalPrice = variantPrice + colorDiff + warrantyDiff + accessoriesTotal;
  const totalOriginalPrice = variantOriginalPrice
    ? variantOriginalPrice + colorDiff + warrantyDiff + accessoriesTotal
    : null;
  const saving = totalOriginalPrice && totalOriginalPrice > totalPrice ? totalOriginalPrice - totalPrice : null;
  const orderable = canOrder && selectedVariant?.canOrder !== false;

  // Display Image (swaps to variant image or color preview image when variant/color changes)
  const activeImage =
    selectedVariant?.image ||
    selectedColor?.previewImg ||
    images.find(image => image.variantId && image.variantId === selectedVariant?.id)?.url ||
    coverImage ||
    images[0]?.url ||
    "";

  // Switch Variant (client-side only: no full page reload, syncs URL & specs sidebar smoothly)
  const handleSelectVariant = (v: HeroVariantItem) => {
    setSelectedVariant(v);
    setCartSuccessMsg("");
    if (typeof window !== "undefined") {
      if (v.sku) {
        const url = new URL(window.location.href);
        url.searchParams.set("sku", v.sku);
        url.searchParams.delete("variant");
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      }
      window.dispatchEvent(
        new CustomEvent("citilap:variant-change", {
          detail: {
            productId,
            productName: v.productName || productName,
            sku: v.sku,
            cpu: v.cpu,
            ram: v.ram,
            storage: v.storage,
            gpu: v.gpu,
            display: v.display,
            conditionLabel: v.conditionLabel,
          },
        })
      );
    }
  };

  // Add to Cart handler
  const handleAddToCart = (redirect = false) => {
    if (!orderable) return;

    addToCart({
      slug: productSlug,
      template: "LAPTOP",
      id: `${productId}-${selectedVariant?.id || "base"}-c${selectedColorIndex}-w${selectedWarrantyIndex}`,
      productId,
      variantId: selectedVariant?.id,
      warrantyName: selectedWarranty?.name,
      name: selectedProductName,
      image: activeImage,
      price: variantPrice + warrantyDiff,
      displayPrice: `${(variantPrice + warrantyDiff).toLocaleString("vi-VN")}₫`,
      variantLabel: [
        selectedVariant?.name,
        selectedColor?.name,
        selectedWarranty?.name,
      ]
        .filter(Boolean)
        .join(" | "),
      quantity: 1,
      maxQuantity: 5,
    });
    for (const accessory of accessories.filter(item => selectedAccessoryIds.includes(item.id))) {
      addToCart({id:JSON.stringify([accessory.id,accessory.variantId || '']),productId:accessory.id,variantId:accessory.variantId,name:accessory.name,image:accessory.image,price:accessory.salePrice,displayPrice:accessory.salePrice.toLocaleString('vi-VN')+'₫',quantity:1,maxQuantity:5});
    }

    if (redirect) {
      router.push('/cart');
    } else {
      setCartSuccessMsg("Đã thêm sản phẩm vào giỏ hàng thành công!");
    }
  };

  return (
    <section className="bg-white rounded-2xl md:rounded-3xl border border-slate-200/90 shadow-sm p-3 sm:p-5 lg:p-6 mb-5 sm:mb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start gap-4 sm:gap-5 lg:gap-x-8 lg:gap-y-4">
        {/* ========================================================= */}
        {/* KHỐI 1 (TRÁI TRÊN): GALLERY ẢNH                           */}
        {/* ========================================================= */}
        <div className="lg:col-span-6">
          <ProductGallery
            images={images}
            productName={selectedProductName}
            discount={discountBadge}
            conditionLabel={selectedVariant?.conditionLabel || conditionLabel}
            inStock={orderable}
            selectedImage={activeImage}
          />
        </div>

        {/* ========================================================= */}
        {/* KHỐI 2 (PHẢI): TIÊU ĐỀ, GIÁ, CẤU HÌNH, MÀU, BH, CTA       */}
        {/* Hiển thị ngay dưới ảnh trên mobile để khách mua nhanh     */}
        {/* ponytail: We keep the tall variant/color/warranty selectors in regular scroll flow and only apply lg:sticky (top = var(--storefront-header-height) + 16px) to the compact purchase action block at the bottom of the right column when the opposite left column is taller. Making the entire multi-option buy box sticky would exceed 100dvh and lock bottom controls out of reach. Upgrade trigger: if variants/warranties move into a compact single-row picker (<420px total height), the entire right column can become sticky. */}
        {/* ========================================================= */}
        <div className="lg:col-span-6 lg:row-span-2 lg:self-stretch flex flex-col space-y-3.5 sm:space-y-4">
          {/* 1. TIÊU ĐỀ SẢN PHẨM & METADATA (ĐÁNH GIÁ, MODEL, THƯƠNG HIỆU) */}
          <div>
            <h1 className="text-[18px] sm:text-[21px] md:text-2xl font-black text-slate-900 leading-snug tracking-tight">
              {selectedProductName}
            </h1>

            <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 text-xs text-slate-600">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0">
                {reviewCount > 0 && (
                  <a
                    href="#danh-gia-khach-hang"
                    className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap text-amber-500 font-bold hover:underline"
                  >
                    <span aria-hidden="true">{'★'.repeat(Math.max(0, Math.min(5, Math.round(Number(averageRating) || 0))))}{'☆'.repeat(5 - Math.max(0, Math.min(5, Math.round(Number(averageRating) || 0))))}</span>
                    <span className="text-slate-800 ml-0.5">{averageRating}</span>
                    <span className="text-slate-500 font-normal">({reviewCount} đánh giá)</span>
                  </a>
                )}
                {brandName && brandName.trim() && (
                  <span className="inline-flex min-h-11 items-center" aria-label={`Hãng ${brandName.trim()}`}>
                    <BrandLogo brand={brandName.trim()} />
                  </span>
                )}
                {modelCode && modelCode.trim() && (
                  <span className="inline-flex min-h-11 items-center whitespace-nowrap">
                    <span>
                      Model:{" "}
                      <strong className="text-slate-800 font-semibold font-mono">
                        {modelCode.trim()}
                      </strong>
                    </span>
                  </span>
                )}
                {!modelCode?.trim() && productionYear && productionYear.trim() && (
                  <span className="inline-flex min-h-11 items-center whitespace-nowrap">
                    <span>
                      Năm SX:{" "}
                      <strong className="text-slate-800 font-semibold">
                        {productionYear.trim()}
                      </strong>
                    </span>
                  </span>
                )}
                {hasSpecs && (
                  <span className="inline-flex items-center whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof window !== "undefined") {
                          window.dispatchEvent(new CustomEvent("citilap:open-full-specs"));
                        }
                      }}
                      className="min-h-11 text-blue-600 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                      <span>Cấu hình chi tiết</span>
                    </button>
                  </span>
                )}
              </div>
              <div className="flex min-h-11 items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (!wishlistCtx) return;
                    if (isLiked) wishlistCtx.removeFromWishlist(productId);
                    else wishlistCtx.addToWishlist({ productId });
                  }}
                  onMouseEnter={() => setDismissedTooltip(null)}
                  onFocus={() => setDismissedTooltip(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setDismissedTooltip("wishlist");
                  }}
                  aria-pressed={isLiked}
                  aria-label={isLiked ? "Đã lưu" : "Yêu thích"}
                  className={`group relative inline-flex h-9 w-9 items-center justify-center rounded-full border text-xs font-bold transition cursor-pointer ${
                    isLiked
                      ? "border-rose-200 bg-rose-50 text-rose-600"
                      : "border-slate-200 bg-white text-slate-600 hover:border-rose-300 hover:bg-rose-50/50 hover:text-rose-600"
                  }`}
                >
                  <Heart className="w-4 h-4 shrink-0" fill={isLiked ? "currentColor" : "none"} />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none group-hover:pointer-events-auto group-focus-visible:pointer-events-auto absolute bottom-full left-1/2 -translate-x-1/2 pb-1.5 z-20 opacity-0 scale-95 transition duration-150 ${
                      dismissedTooltip === "wishlist"
                        ? ""
                        : "group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100"
                    }`}
                  >
                    <span className="block whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-md">
                      {isLiked ? "Đã lưu" : "Yêu thích"}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!compareCtx) return;
                    if (isInCompare) {
                      compareCtx.removeFromCompare(productId);
                    } else {
                      compareCtx.addToCompare({
                        id: productId,
                        name: selectedProductName,
                        slug: productSlug || productId,
                        price: totalPrice,
                        image: activeImage,
                      });
                    }
                  }}
                  onMouseEnter={() => setDismissedTooltip(null)}
                  onFocus={() => setDismissedTooltip(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setDismissedTooltip("compare");
                  }}
                  aria-pressed={isInCompare}
                  aria-label={isInCompare ? "Đang so sánh" : "So sánh"}
                  className={`group relative inline-flex h-9 w-9 items-center justify-center rounded-full border text-xs font-bold transition cursor-pointer ${
                    isInCompare
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-blue-500 hover:bg-blue-50/50 hover:text-blue-600"
                  }`}
                >
                  <Scale className="w-4 h-4 shrink-0" />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none group-hover:pointer-events-auto group-focus-visible:pointer-events-auto absolute bottom-full left-1/2 -translate-x-1/2 pb-1.5 z-20 opacity-0 scale-95 transition duration-150 ${
                      dismissedTooltip === "compare"
                        ? ""
                        : "group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100"
                    }`}
                  >
                    <span className="block whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-md">
                      {isInCompare ? "Đang so sánh" : "So sánh"}
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. KHỐI GIÁ NẰM TRÊN ĐẦU (DỄ THEO DÕI NHẤT) */}
          <div className="rounded-xl border border-rose-200 bg-gradient-to-r from-rose-50/80 via-white to-amber-50/50 p-3 sm:p-3.5 relative overflow-hidden">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-rose-700 text-[11px] font-bold uppercase tracking-wider">
                  {saving ? 'GIÁ ƯU ĐÃI' : 'GIÁ BÁN'}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="text-[22px] sm:text-[24px] md:text-3xl font-black text-rose-600 tracking-tight tabular-nums">
                  {totalPrice.toLocaleString("vi-VN")}₫
                </span>
                {totalOriginalPrice && totalOriginalPrice > totalPrice && (
                  <span className="text-sm sm:text-base text-slate-600 line-through tabular-nums">
                    {totalOriginalPrice.toLocaleString("vi-VN")}₫
                  </span>
                )}
                {saving && saving > 0 && (
                  <span className="px-2.5 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-xs whitespace-nowrap">
                    Tiết kiệm {saving.toLocaleString("vi-VN")}₫
                  </span>
                )}
              </div>
            </div>

            {/* Tóm tắt cấu hình đang chọn */}
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <div className="flex items-center gap-1.5 text-slate-700 flex-wrap">
                <span className="font-bold text-slate-900">Đang chọn:</span>
                <span className="font-semibold text-blue-700">
                  {selectedVariant?.name || productName}
                </span>
                {selectedColor && (
                  <span className="font-semibold text-slate-700 bg-white px-2.5 py-0.5 rounded-md border border-slate-200">
                    {selectedColor.name}
                  </span>
                )}
              </div>
              {selectedWarranty && (
                <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {selectedWarranty.name}
                </span>
              )}
            </div>
          </div>

          {/* 3A. CÁC CẤU HÌNH LIÊN KẾT CÙNG DÒNG (TỐI ĐA 9 TÙY CHỌN GẦN NHẤT, KHÔNG TIÊU ĐỀ) */}
          {visibleLinkedConfigs.length > 1 && (
            <section aria-label="Chọn cấu hình cùng dòng">
              <div id="product-linked-config-options" className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {visibleLinkedConfigs.map((item) => {
                  const condBadgeClass =
                    item.conditionCode === "NEW"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : item.conditionCode === "LIKE_NEW"
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : "bg-slate-100 text-slate-700 border-slate-200";
                  const cardClass = `relative min-w-0 min-h-[76px] overflow-hidden text-center px-2.5 py-2 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    item.isCurrent
                      ? item.isFlashSale
                        ? "border-rose-600 bg-rose-50/80 text-rose-950 ring-1 ring-rose-600"
                        : "border-blue-600 bg-blue-50/70 text-blue-950 ring-1 ring-blue-600"
                      : item.inStock
                      ? "border-slate-200 bg-white hover:border-blue-400 hover:bg-slate-50/70 text-slate-800"
                      : "border-slate-200 bg-slate-50/80 text-slate-600 opacity-70 hover:opacity-95"
                  }`;

                  const cardBody = (
                    <>
                      {/* Corner checkmark badge (active card) */}
                      {item.isCurrent && (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute top-0 right-0 h-5 w-5 ${
                            item.isFlashSale ? "text-rose-600" : "text-blue-600"
                          }`}
                        >
                          <svg viewBox="0 0 20 20" className="h-5 w-5 fill-current">
                            <path d="M0 0h20v20z" />
                          </svg>
                          <Check className="absolute top-[2px] right-[2px] h-2.5 w-2.5 text-white stroke-[3.2]" />
                        </span>
                      )}

                      {/* Top row: Condition badge + optional Flash Sale badge */}
                      <div className="flex flex-wrap items-center justify-center gap-1 pr-2">
                        <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold border leading-none ${condBadgeClass}`}>
                          {item.conditionBadge}
                        </span>
                        {item.isFlashSale && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black text-white leading-none">
                            <Flame aria-hidden="true" className="h-2.5 w-2.5" />
                            SALE
                          </span>
                        )}
                      </div>

                      {/* Concise configuration label */}
                      <span
                        className={`text-[11.5px] sm:text-xs font-bold leading-snug break-words line-clamp-3 ${
                          item.isCurrent ? "text-blue-950" : "text-slate-800"
                        }`}
                      >
                        {item.label}
                      </span>

                      {/* Price & stock status */}
                      <div className="flex flex-wrap items-baseline justify-center gap-x-1.5 gap-y-0.5">
                        <span className="text-xs font-extrabold text-rose-600 tabular-nums">
                          {item.price > 0 ? `${item.price.toLocaleString("vi-VN")}₫` : "Liên hệ"}
                        </span>
                        {!item.inStock && (
                          <span className="rounded bg-slate-200 px-1 py-0.5 text-[9px] font-bold text-slate-600 leading-none">
                            Hết hàng
                          </span>
                        )}
                      </div>
                    </>
                  );

                  if (item.isCurrent) {
                    return (
                      <div key={item.productId} aria-current="page" className={cardClass}>
                        {cardBody}
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={item.productId}
                      href={item.href}
                      className={cardClass}
                    >
                      {cardBody}
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3B. CHỌN CẤU HÌNH NỘI BỘ (ẩn nếu chỉ 1 variant và đã có khối cấu hình liên kết) */}
          {variants.length > 0 && (linkedConfigs.length <= 1 || variants.length > 1) && (
            <section aria-label="Chọn cấu hình" className="space-y-2 sm:space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900">
                  {linkedConfigs.length > 1 ? "Tùy chọn phiên bản" : "Chọn cấu hình"}
                </h2>
              </div>

              <div id="product-variant-options" className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                {variants.map((item, index) => {
                  const isSelected = item.id === selectedVariant?.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectVariant(item)}
                      aria-pressed={isSelected}
                      className={`relative min-w-0 min-h-11 text-left px-3 py-2 rounded-lg border transition-colors ${!showAllVariants && index >= 6 && !isSelected ? 'hidden' : 'flex'} flex-col gap-0.5 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        item.isFlashSale
                          ? isSelected
                            ? "border-rose-600 bg-rose-50 text-rose-950 ring-1 ring-rose-600"
                            : "border-rose-300 bg-gradient-to-b from-rose-50 to-white hover:border-rose-500 text-slate-800"
                          : isSelected
                          ? "border-blue-600 bg-blue-50/70 text-blue-950 ring-1 ring-blue-600"
                          : "border-slate-200 bg-white hover:border-blue-400 hover:bg-slate-50/60 text-slate-800"
                      }`}
                    >
                      {/* Checkmark badge */}
                      {isSelected && (
                        <span className="absolute top-2 right-2 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-600 text-white">
                          <Check aria-hidden="true" className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}

                      {/* Tag badge */}
                      {item.tag && (
                        <span className="mb-1 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 text-[10px] font-bold">
                          {item.tag}
                        </span>
                      )}

                      <div>
                        {item.isFlashSale && (
                          <span className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] sm:text-xs font-black text-white">
                            <Flame aria-hidden="true" className="h-3 w-3 shrink-0" />
                            FLASH SALE
                          </span>
                        )}
                        <span className={`text-xs font-bold block pr-4 leading-snug break-words ${
                          isSelected ? "text-blue-950" : "text-slate-900"
                        }`}>
                          {item.name}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-xs font-bold text-rose-600 tabular-nums">
                          {item.price.toLocaleString("vi-VN")}₫
                        </span>
                        {item.originalPrice && item.originalPrice > item.price && (
                          <span className="text-[10px] sm:text-xs text-slate-600 line-through tabular-nums">
                            {item.originalPrice.toLocaleString("vi-VN")}₫
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              {(showAllVariants || hiddenVariantCount > 0) && (
                <button
                  type="button"
                  aria-expanded={showAllVariants}
                  aria-controls="product-variant-options"
                  onClick={() => setShowAllVariants(!showAllVariants)}
                  className="flex min-h-11 w-full items-center justify-center gap-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 rounded-lg focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  {showAllVariants ? 'Thu gọn cấu hình' : `Xem thêm ${hiddenVariantCount} cấu hình`}
                  <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${showAllVariants ? 'rotate-180' : ''}`} />
                </button>
              )}
            </section>
          )}

          {/* 4. CHỌN MÀU SẮC CARD 365 (ẨN NẾU <= 1 OPTION) */}
          {colorOptions.length > 1 && (
            <section aria-label="Chọn màu sắc" className="space-y-2 sm:space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900">Chọn màu sắc <span className="font-normal text-slate-500">({colorOptions.length})</span></h2>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                {colorOptions.map((c, idx) => {
                  const isSelected = c.name === selectedColor?.name;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {const variant = variants.find(v => v.color === c.name && v.subSpecs === selectedVariant?.subSpecs) || variants.find(v => v.color === c.name);if (variantColors.length && variant) handleSelectVariant(variant);else setSelectedColorIndex(idx);}}
                      className={`relative min-h-11 flex items-center justify-between p-2.5 sm:p-3 rounded-xl sm:rounded-2xl border-2 transition cursor-pointer select-none ${
                        isSelected
                          ? "border-blue-600 bg-blue-50/60 font-bold text-blue-950 ring-2 ring-blue-500/20"
                          : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full border border-slate-300 shadow-2xs shrink-0"
                          style={{ backgroundColor: c.hex }}
                        />
                        <span className="text-xs sm:text-sm font-semibold truncate">{c.name}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {c.priceDiff > 0 && (
                          <span className="text-[10px] sm:text-xs font-bold text-rose-600">
                            +{c.priceDiff.toLocaleString("vi-VN")}₫
                          </span>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 stroke-[2.5]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 5. CHỌN GÓI BẢO HÀNH CARD 365 (ẨN NẾU <= 1 OPTION) */}
          {warranties.length > 1 && (
            <section aria-label="Chọn bảo hành" className="space-y-2 sm:space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900">Chọn gói bảo hành</h2>
                <Link
                  href="/chinh-sach-bao-hanh"
                  className="inline-flex min-h-11 items-center text-[11px] sm:text-xs text-blue-600 hover:underline font-semibold"
                >
                  Chi tiết BH →
                </Link>
              </div>

              <div className={`grid grid-cols-2 ${warranties.length > 2 ? 'sm:grid-cols-3' : ''} gap-2 sm:gap-2.5`}>
                {warranties.map((w, idx) => {
                  const isSelected = idx === selectedWarrantyIndex;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setSelectedWarrantyIndex(idx)}
                      aria-pressed={isSelected}
                      className={`relative min-h-11 rounded-lg border text-left p-2.5 transition flex flex-col justify-between cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                        isSelected
                          ? "border-emerald-600 bg-emerald-50/70 text-emerald-950 ring-1 ring-emerald-600"
                          : "border-slate-200 bg-white hover:border-emerald-400 text-slate-800"
                      }`}
                    >
                      {/* Tag badge */}
                      {w.tag && (
                        <span className="absolute -top-2.5 left-2.5 sm:left-3 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] sm:text-[11px] font-bold shadow-xs">
                          {w.tag}
                        </span>
                      )}

                      <div>
                        <div className="flex items-start justify-between gap-1">
                          <span className={`text-xs sm:text-sm font-black leading-tight ${isSelected ? "text-emerald-950" : "text-slate-900"}`}>
                            {w.name}
                          </span>
                          {isSelected && (
                            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white text-[10px] font-black shrink-0">
                              ✓
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
                        <span className={`text-xs sm:text-sm font-bold tabular-nums ${w.priceDiff <= 0 ? "text-emerald-700" : "text-slate-900"}`}>
                          {w.priceDiff === 0 ? "Miễn phí" : `${w.priceDiff > 0 ? '+' : ''}${w.priceDiff.toLocaleString("vi-VN")}₫`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 6. KHỐI QUÀ TẶNG KÈM THEO MÁY */}
          {gifts.length > 0 && <div className="rounded-2xl border border-amber-300/80 bg-gradient-to-b from-amber-50/70 to-orange-50/30 p-4 space-y-2 relative">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-black text-amber-950 uppercase tracking-wide">
              <Gift className="w-4 h-4 text-rose-600" />
              <span>QUÀ TẶNG KÈM THEO MÁY:</span>
            </div>
            <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
              {gifts.map((gift, index) => <li key={index} className="flex items-start gap-2"><span className="text-rose-600 font-bold shrink-0">●</span><span>{gift}</span></li>)}
            </ul>
          </div>}

          {/* 7. CỤM NÚT HÀNH ĐỘNG MUA HÀNG (STICKY COMPACT SURFACE TRÊN PC KHI ĐỦ ĐỘ CAO) */}
          <div
            ref={primaryBuyActionRef}
            data-pdp-primary-actions="true"
            className="space-y-2.5 pt-1 lg:sticky lg:top-[calc(var(--storefront-header-height,4.5rem)+16px)] lg:bg-white/95 lg:backdrop-blur-xs lg:py-2 lg:rounded-2xl"
          >
            {/* Nút Hero Mua Ngay (MỞ MODAL ĐẶT HÀNG NHANH) */}
            <button
              type="button"
              onClick={() => orderable && setIsQuickCheckoutOpen(true)}
              disabled={!orderable}
              className="w-full min-h-11 flex flex-col items-center justify-center py-3 sm:py-3.5 px-3.5 sm:px-4 rounded-2xl bg-gradient-to-r from-rose-600 via-rose-500 to-red-600 hover:from-rose-700 hover:to-red-700 disabled:from-slate-300 disabled:to-slate-400 disabled:text-slate-600 disabled:shadow-none disabled:cursor-not-allowed text-white font-black shadow-lg shadow-rose-600/25 transition cursor-pointer active:scale-[0.99]"
            >
              <div className="flex items-center gap-2 text-base sm:text-lg tracking-tight">
                <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                {orderable ? (
                  <span>MUA NGAY</span>
                ) : (
                  <span>LIÊN HỆ ĐỂ ĐƯỢC TƯ VẤN</span>
                )}
              </div>
              <span className="text-[11px] sm:text-xs font-normal text-rose-100 mt-0.5">
                {orderable
                  ? "Giao tận nơi hoặc nhận tại shop · Kiểm tra máy hài lòng mới thanh toán"
                  : "Kiểm tra tình trạng kho và cấu hình tương đương"}
              </span>
            </button>

            {/* 2 Nút phụ: Trả góp & Thêm vào giỏ */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIsInstallmentOpen(true)}
                className="min-h-11 flex flex-col items-center justify-center py-2.5 px-3 rounded-xl border-2 border-blue-600 bg-blue-50/50 hover:bg-blue-100/70 text-blue-800 transition cursor-pointer"
              >
                <span className="font-bold text-xs sm:text-sm flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-blue-600 shrink-0" /> TƯ VẤN TRẢ GÓP
                </span>
                <span className="text-[11px] sm:text-xs text-blue-600">Xem dự toán và gửi yêu cầu</span>
              </button>

              <button
                type="button"
                onClick={() => handleAddToCart(false)}
                disabled={!orderable}
                className="min-h-11 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border-2 border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 transition cursor-pointer font-bold text-xs sm:text-sm"
              >
                <ShoppingCart className="w-4 h-4 text-slate-600 shrink-0" />
                <span>THÊM VÀO GIỎ</span>
              </button>
            </div>

            {/* Thông báo thêm giỏ hàng thành công */}
            {cartSuccessMsg && (
              <div role="status" aria-live="polite" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs sm:text-sm text-emerald-800 flex items-center justify-between gap-2">
                <span>{cartSuccessMsg}</span>
                <Link href="/cart" className="min-h-11 font-bold underline shrink-0 hover:text-emerald-900 inline-flex items-center gap-0.5">
                  Xem giỏ hàng <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}

            {/* Tình trạng showroom & đặt lịch xem máy trực tiếp */}
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-900">Xem &amp; test máy trực tiếp tại 2 Showroom</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700 shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  {orderable ? "Đang mở cửa" : "Liên hệ kiểm kho"}
                </span>
              </div>
              <ul className="space-y-1 text-[11px] sm:text-xs text-slate-700">
                <li className="flex items-start justify-between gap-2">
                  <span>
                    <strong className="text-slate-900">Hà Nội:</strong>{" "}
                    {settings?.addressHanoi || businessProfile.locations[0]?.address}
                  </span>
                  <a
                    href={`tel:${(settings?.storePhone || businessProfile.phone).replace(/[^+\d]/g, "")}`}
                    className="font-bold text-blue-700 hover:underline shrink-0 tabular-nums"
                  >
                    {settings?.storePhone || businessProfile.displayPhone}
                  </a>
                </li>
                <li className="flex items-start justify-between gap-2">
                  <span>
                    <strong className="text-slate-900">Bắc Ninh:</strong>{" "}
                    {settings?.addressBacNinh || businessProfile.locations[1]?.address}
                  </span>
                  <a
                    href={`tel:${(settings?.storePhoneBacNinh || businessProfile.locations[1]?.phone || businessProfile.phone).replace(/[^+\d]/g, "")}`}
                    className="font-bold text-blue-700 hover:underline shrink-0 tabular-nums"
                  >
                    {settings?.storePhoneBacNinh || businessProfile.locations[1]?.displayPhone}
                  </a>
                </li>
              </ul>
              <Link
                href={`/lien-he?intent=appointment&product=${encodeURIComponent(productId)}`}
                prefetch={false}
                className="w-full min-h-11 py-2 px-3 rounded-lg border border-blue-200 bg-white hover:bg-blue-50/70 text-blue-700 text-xs font-bold transition flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Đặt lịch hẹn giữ máy &amp; test trực tiếp tại Showroom</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 text-blue-600" />
              </Link>
            </div>

            {/* Hotline tư vấn */}
            <div className="flex items-center justify-center gap-2 pt-1 text-xs sm:text-sm text-slate-600">
              <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Tư vấn kỹ thuật & cấu hình riêng:{" "}
                <a href={`tel:${phone.replace(/\s+/g, "")}`} className="inline-flex min-h-11 items-center text-blue-600 font-bold hover:underline">
                  {phone}
                </a>{" "}
                (Zalo / Miễn phí)
              </span>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* KHỐI 3 (TRÁI DƯỚI): ĐẶC QUYỀN AN TÂM & MUA KÈM DEAL SỐC   */}
        {/* ========================================================= */}
        <div className="lg:col-span-6 space-y-4">
          <ProductTrustBadges items={settings?.productTrustItems} />
          <ProductAccessoriesCombo
            accessories={accessories}
            selectedIds={selectedAccessoryIds}
            onToggle={toggleAccessory}
          />
        </div>
      </div>

      {/* ========================================================= */}
      {/* FLOATING BOTTOM PURCHASE BAR (HIỆN NGAY TRÊN SP, 450PX PC) */}
      {/* ========================================================= */}
      <ProductFloatingBar
        productName={selectedProductName}
        image={activeImage}
        variantLabel={selectedVariant?.name}
        colorLabel={selectedColor?.name}
        totalPrice={totalPrice}
        phone={phone}
        orderable={orderable}
        observeTargetRef={primaryBuyActionRef}
        onAddToCart={() => handleAddToCart(false)}
        onBuyNow={() => orderable && setIsQuickCheckoutOpen(true)}
      />

      {/* ========================================================= */}
      {/* MODAL 1: ĐẶT HÀNG NHANH 1 PHÚT                             */}
      {/* ========================================================= */}
      {isQuickCheckoutOpen && (
        <Suspense fallback={null}>
          <ProductQuickCheckoutModal
            isOpen={isQuickCheckoutOpen}
            onClose={() => setIsQuickCheckoutOpen(false)}
            productInfo={{
              id: productId,
              items: [{productId,variantId:selectedVariant?.id || null,warrantyName:selectedWarranty?.name || null,quantity:1}, ...accessories.filter(item => selectedAccessoryIds.includes(item.id)).map(item => ({productId:item.id,variantId:item.variantId || null,quantity:1}))],
              name: selectedProductName,
              image: activeImage,
              variantLabel: selectedVariant?.name,
              colorLabel: selectedColor?.name,
              warrantyLabel: selectedWarranty?.name,
              accessoriesLabels: selectedAccessoryIds
                .map((id) => accessories.find((a) => a.id === id)?.name)
                .filter(Boolean) as string[],
              totalPrice,
            }}
          />
        </Suspense>
      )}

      {/* ========================================================= */}
      {/* MODAL 2: BẢNG TÍNH TRẢ GÓP 0% TƯƠNG TÁC                    */}
      {/* ========================================================= */}
      {isInstallmentOpen && (
        <Suspense fallback={null}>
          <InstallmentCalculatorModal
            isOpen={isInstallmentOpen}
            onClose={() => setIsInstallmentOpen(false)}
            price={totalPrice}
            productName={selectedProductName}
          />
        </Suspense>
      )}
    </section>
  );
}
