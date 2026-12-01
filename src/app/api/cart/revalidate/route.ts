import { NextResponse } from 'next/server';
import { mediaEnvironment } from '@/server/media-http';
import { getStorefrontPricingContext, resolvePrice, PricingTargetError } from '@/server/services/pricing.service';
import { resolveProductWarranty } from '@/lib/product-warranty';
import { checkInMemoryRateLimit, getClientIp, hashIp } from '@/lib/rate-limiter';

export const runtime = 'edge';

interface RevalidateCartItem {
  id: string;
  productId: string;
  variantId?: string | null;
  warrantyName?: string | null;
  expectedPrice?: number;
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rate = checkInMemoryRateLimit(`rl:cart-revalidate:${hashIp(ip)}`, 60, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, code: 'RATE_LIMITED', error: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } }
      );
    }

    const body = (await request.json().catch(() => null)) as { items?: RevalidateCartItem[] } | null;
    if (!body || !Array.isArray(body.items)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_CART_PAYLOAD', error: 'Dữ liệu giỏ hàng không hợp lệ (cần mảng items).' },
        { status: 400 }
      );
    }

    if (body.items.length === 0) {
      return NextResponse.json({
        success: true,
        evaluatedAt: new Date().toISOString(),
        hasPriceChanges: false,
        items: [],
      });
    }

    // Bounding guard: max 50 items to prevent resource exhaustion
    if (body.items.length > 50) {
      return NextResponse.json(
        { success: false, code: 'TOO_MANY_ITEMS', error: 'Số lượng sản phẩm trong giỏ hàng vượt quá giới hạn (tối đa 50 mục).' },
        { status: 400 }
      );
    }

    // Validate each item shape
    const validId = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
    const ids = new Set<string>();
    for (let i = 0; i < body.items.length; i++) {
      const it = body.items[i];
      if (!it || typeof it !== 'object' || !validId(it.id) || !validId(it.productId) || ids.has(it.id.trim()) ||
          (it.variantId !== undefined && it.variantId !== null && !validId(it.variantId)) ||
          (it.warrantyName != null && (typeof it.warrantyName !== 'string' || !it.warrantyName.trim() || it.warrantyName.length > 240)) ||
          (it.expectedPrice !== undefined && (!Number.isSafeInteger(it.expectedPrice) || it.expectedPrice < 0))) {
        return NextResponse.json(
          { success: false, code: 'INVALID_CART_ITEM', error: `Mục thứ ${i + 1} không hợp lệ (cần productId).` },
          { status: 400 }
        );
      }
      ids.add(it.id.trim());
    }

    const env = await mediaEnvironment();
    const evaluatedAt = new Date();
    const pricingContext = await getStorefrontPricingContext(env.DB, evaluatedAt);

    // Batch-load ProductStudio.published once for all items that specify a warrantyName (avoids N+1 queries).
    const warrantyProductIds = [...new Set(body.items.filter((it) => it.warrantyName).map((it) => it.productId.trim()))];
    const studioPublishedByProductId = new Map<string, string | null>();
    if (warrantyProductIds.length > 0) {
      const placeholders = warrantyProductIds.map(() => '?').join(',');
      const studioRows = await env.DB
        .prepare(`SELECT productId, published FROM ProductStudio WHERE productId IN (${placeholders})`)
        .bind(...warrantyProductIds)
        .all<{ productId: string; published: string | null }>();
      for (const row of studioRows.results || []) {
        studioPublishedByProductId.set(row.productId, row.published);
      }
    }

    const revalidatedItems = await Promise.all(
      body.items.map(async (item) => {
        try {
          const trimmedProductId = item.productId.trim();
          const resolved = await resolvePrice({
            productId: trimmedProductId,
            variantId: item.variantId && item.variantId.trim() ? item.variantId.trim() : null,
            settings: pricingContext,
            at: evaluatedAt,
            explicitDb: env.DB,
          });

          const studioPublished = item.warrantyName ? (studioPublishedByProductId.get(trimmedProductId) ?? null) : null;
          const warranty = resolveProductWarranty(studioPublished, item.warrantyName);
          const price = resolved.effectivePrice + (warranty?.adjustment || 0);
          if (!Number.isSafeInteger(price) || price < 0) throw new Error('WARRANTY_UNAVAILABLE');
          const expected = typeof item.expectedPrice === 'number' ? item.expectedPrice : null;
          const priceChanged = expected !== null && expected !== price;

          return {
            id: item.id,
            productId: item.productId.trim(),
            variantId: item.variantId || null,
            price,
            regularPrice: resolved.regularPrice,
            compareAtPrice: resolved.compareAtPrice,
            isOnSale: resolved.isOnSale,
            discountPercent: resolved.discountPercent,
            priceChanged,
            oldPrice: expected,
            newPrice: price,
            available: true,
          };
        } catch (err: unknown) {
          // If it is a known business pricing target error (missing product/variant or not active/orderable)
          if (err instanceof PricingTargetError || (err instanceof Error && err.message === 'WARRANTY_UNAVAILABLE')) {
            return {
              id: item.id,
              productId: item.productId.trim(),
              variantId: item.variantId || null,
              available: false,
              unavailableReason: err instanceof PricingTargetError ? err.code : err.message,
              priceChanged: false,
            };
          }
          // Infrastructure or database connection error: DO NOT swallow into available: false!
          // Re-throw so the endpoint returns HTTP 500 Infrastructure Error
          throw err;
        }
      })
    );

    const hasAnyChange = revalidatedItems.some((it) => it.priceChanged);

    return NextResponse.json({
      success: true,
      evaluatedAt: evaluatedAt.toISOString(),
      hasPriceChanges: hasAnyChange,
      items: revalidatedItems,
    });
  } catch (error) {
    console.error('[CartRevalidateAPI] Infrastructure error during cart revalidation:', error);
    return NextResponse.json(
      {
        success: false,
        code: 'INFRASTRUCTURE_ERROR',
        error: 'Không thể kết nối cơ sở dữ liệu để xác thực giỏ hàng. Vui lòng thử lại sau.',
      },
      { status: 500 }
    );
  }
}
