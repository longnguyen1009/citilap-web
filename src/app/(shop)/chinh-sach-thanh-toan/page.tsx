import type { Metadata } from "next";
import PolicyLayout from "@/components/policy/PolicyLayout";
import { businessProfile } from "@/config/business-profile";
import { getStorefrontSettings } from "@/server/services/storefront-cms.service";
import {
  formatSeoTitle,
  generateBreadcrumbJsonLd,
  serializeJsonLd,
} from "@/lib/seo-helpers";

const pageDescription =
  "Chính sách thanh toán tại CitiLap theo Điều 10 Nghị định 248/2026/NĐ-CP: COD đồng kiểm, chuyển khoản VietQR/Napas 247, thanh toán tại showroom, hoàn tiền trong 7 ngày làm việc và quy định an toàn giao dịch.";

export const metadata: Metadata = {
  title: formatSeoTitle("Chính sách về thanh toán"),
  description: pageDescription,
  alternates: { canonical: `${businessProfile.canonicalSiteUrl}/chinh-sach-thanh-toan` },
};

export default async function PaymentPolicyPage() {
  const settings = await getStorefrontSettings().catch(() => null);
  const displayPhone = settings?.storePhone || businessProfile.displayPhone;
  const email = settings?.storeEmail || businessProfile.email;
  const hanoiAddr = settings?.addressHanoi || businessProfile.locations[0].address;
  const bacNinhAddr = settings?.addressBacNinh || businessProfile.locations[1].address;

  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: "Trang chủ", href: "/" },
    { name: "Chính sách thanh toán", href: "/chinh-sach-thanh-toan" },
  ]);

  return (
    <PolicyLayout
      currentSlug="chinh-sach-thanh-toan"
      title="Chính sách về thanh toán"
      subtitle="Công khai các phương thức thanh toán, quy trình hoàn tiền và bảo đảm an toàn giao dịch theo Điều 10 Nghị định 248/2026/NĐ-CP"
      isPublished={true}
      lastUpdated="30/11/2026"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <section className="space-y-6">
        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">1. Các phương thức thanh toán áp dụng</h2>
          <p className="text-sm leading-relaxed mb-3">
            Khi gửi yêu cầu đặt hàng tại <strong>citilap.vn</strong>, đơn hàng được ghi nhận ở trạng thái <em>Chờ xác nhận</em> và khách hàng không bắt buộc thanh toán trực tuyến ngay lập tức. Khách hàng lựa chọn một trong các phương thức sau:
          </p>
          <ul className="list-disc pl-5 space-y-2.5 text-sm">
            <li>
              <strong>Thanh toán khi nhận hàng (COD):</strong> Áp dụng cho đơn giao hàng tận nơi toàn quốc. Khách hàng được mở hộp <strong>đồng kiểm ngoại hình máy, cấu hình, phụ kiện và tem bảo hành</strong> trước khi thanh toán cho nhân viên giao hàng.
            </li>
            <li>
              <strong>Chuyển khoản ngân hàng (VietQR / Napas 247):</strong> Áp dụng cho khách hàng thanh toán trước, đặt cọc giao hàng (nếu có thỏa thuận) hoặc thanh toán khi nhận máy. Khách hàng quét mã VietQR trên trang xác nhận đơn hàng chính thức của <strong>citilap.vn</strong> hoặc chuyển khoản nhanh 24/7 theo đúng thông tin người thụ hưởng được CitiLap xác nhận, ghi rõ mã đơn hàng / số điện thoại đặt hàng.
            </li>
            <li>
              <strong>Thanh toán trực tiếp tại cơ sở:</strong> Hỗ trợ tiền mặt hoặc chuyển khoản ngân hàng khi mua trực tiếp tại <strong>CitiLap Hà Nội</strong> ({hanoiAddr}) hoặc <strong>CitiLap Bắc Ninh</strong> ({bacNinhAddr}), hoặc khi nhận đơn online tại quầy ở cơ sở Hà Nội.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">2. Quy định về đặt cọc (nếu có) và xác nhận thanh toán</h2>
          <p className="text-sm leading-relaxed">
            Với một số đơn hàng giá trị cao giao đi tỉnh xa hoặc yêu cầu nâng cấp cấu hình riêng theo đặt hàng, nhân viên CitiLap có thể trao đổi thỏa thuận một khoản đặt cọc hợp lý để xác thực nhu cầu nhận hàng. Khoản đặt cọc luôn được thông báo rõ trước khi gửi hàng và được trừ trực tiếp vào số tiền thanh toán COD khi nhận máy. Sau khi nhận tiền chuyển khoản, CitiLap đối soát và xác nhận ngay qua điện thoại, Zalo hoặc email.
          </p>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">3. Phương thức và thời hạn hoàn tiền</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              <strong>Trường hợp hoàn tiền:</strong> Sản phẩm lỗi kỹ thuật trong 07 ngày đầu hoặc giao sai hàng/cấu hình nhưng không có máy tương đương thay thế; sản phẩm trong thời hạn bảo hành không thể khắc phục phù hợp; khách hàng đã chuyển khoản nhưng hủy đơn hợp lệ trước khi xuất kho hoặc giao hàng thất bại do lỗi của bên bán.
            </li>
            <li>
              <strong>Phương thức hoàn tiền:</strong> Chuyển khoản ngân hàng trực tiếp về đúng số tài khoản của người thanh toán hoặc hoàn tiền mặt trực tiếp tại cơ sở CitiLap Hà Nội kèm biên bản xác nhận.
            </li>
            <li>
              <strong>Thời hạn hoàn tiền:</strong> Trong vòng <strong>07 (bảy) ngày làm việc</strong> kể từ thời điểm CitiLap nhận lại hàng hóa (nếu đã giao) và hai bên xác nhận phương án hoàn tiền.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">4. Quy định về cơ chế tích điểm / hoàn điểm</h2>
          <p className="text-sm leading-relaxed">
            Nền tảng <strong>citilap.vn</strong> hiện <strong>không áp dụng</strong> cơ chế tích điểm, hoàn điểm hay ví điểm nội bộ. Nếu triển khai trong tương lai, CitiLap sẽ công bố đầy đủ quy chế sử dụng và tuân thủ nguyên tắc <strong>điểm tích lũy không được quy đổi để rút tiền mặt</strong> theo Điều 10 Nghị định 248/2026/NĐ-CP.
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>An toàn giao dịch thanh toán:</strong> Website <strong>citilap.vn</strong> không lưu trữ số thẻ thanh toán, mã CVV/CVC, mật khẩu ngân hàng hay mã OTP. Quý khách chỉ chuyển khoản theo đúng thông tin hiển thị trên trang xác nhận đơn hàng chính thức hoặc được xác nhận từ Hotline <strong>{displayPhone}</strong> / Email <strong>{email}</strong>.
        </div>
      </section>
    </PolicyLayout>
  );
}
