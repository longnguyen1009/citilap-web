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
  "Chính sách giá tại CitiLap theo Điều 8 Nghị định 248/2026/NĐ-CP: niêm yết giá VNĐ minh bạch, công khai rõ thuế, phí vận chuyển, phí đóng gói và chính sách giá khuyến mãi.";

export const metadata: Metadata = {
  title: formatSeoTitle("Chính sách giá hàng hóa và dịch vụ"),
  description: pageDescription,
  alternates: { canonical: `${businessProfile.canonicalSiteUrl}/chinh-sach-gia` },
};

export default async function PricingPolicyPage() {
  const settings = await getStorefrontSettings().catch(() => null);
  const displayPhone = settings?.storePhone || businessProfile.displayPhone;
  const email = settings?.storeEmail || businessProfile.email;
  const hanoiAddr = settings?.addressHanoi || businessProfile.locations[0].address;

  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: "Trang chủ", href: "/" },
    { name: "Chính sách giá", href: "/chinh-sach-gia" },
  ]);

  return (
    <PolicyLayout
      currentSlug="chinh-sach-gia"
      title="Chính sách giá hàng hóa và dịch vụ"
      subtitle="Công khai minh bạch nguyên tắc niêm yết giá, thuế và các chi phí liên quan theo Điều 8 Nghị định 248/2026/NĐ-CP"
      isPublished={true}
      lastUpdated="30/11/2026"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <section className="space-y-6">
        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">1. Đơn vị tiền tệ và nguyên tắc niêm yết giá</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              <strong>Đơn vị tiền tệ:</strong> Toàn bộ giá bán hiển thị trên website <strong>citilap.vn</strong> được niêm yết rõ ràng bằng <strong>Đồng Việt Nam (VNĐ / đ)</strong>.
            </li>
            <li>
              <strong>Giá theo cấu hình (SKU) và gói bảo hành:</strong> Mỗi dòng sản phẩm có thể có nhiều tùy chọn cấu hình (CPU, RAM, SSD, GPU, tình trạng Mới 100% hoặc Like New/Đã qua sử dụng) và các gói bảo hành (03, 06 hoặc 12 tháng). Giá bán cuối cùng thay đổi tương ứng theo đúng tùy chọn khách hàng chọn trên trang sản phẩm.
            </li>
            <li>
              <strong>Sản phẩm hiển thị &ldquo;Liên hệ&rdquo;:</strong> Áp dụng cho các cấu hình đặc thù hoặc máy Like New có giá phụ thuộc tình trạng thực tế từng chiếc tại thời điểm tư vấn. Nhân viên sẽ báo giá cụ thể, trọn gói trước khi khách hàng xác nhận đặt mua.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">2. Các khoản thuế, phí đã bao gồm và chưa bao gồm trong giá niêm yết</h2>
          <div className="overflow-x-auto my-3">
            <table className="w-full text-left border-collapse border border-gray-200 text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-100 text-gray-800">
                  <th className="p-3 border border-gray-200">Hạng mục chi phí</th>
                  <th className="p-3 border border-gray-200">Trạng thái trong giá niêm yết</th>
                  <th className="p-3 border border-gray-200">Quy định chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Thuế và chứng từ bán hàng</td>
                  <td className="p-3 border border-gray-200">Công khai theo quy định thuế Hộ kinh doanh</td>
                  <td className="p-3 border border-gray-200">
                    Hộ Kinh Doanh Citi Lap thực hiện nghĩa vụ thuế theo quy định pháp luật. Giá niêm yết là giá bán lẻ trực tiếp; trường hợp tổ chức/doanh nghiệp cần xuất hóa đơn theo quy định thuế, nhân viên thông báo rõ các khoản thuế phát sinh (nếu có) trước khi chốt đơn.
                  </td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Đóng gói chống sốc &amp; cài đặt cơ bản</td>
                  <td className="p-3 border border-gray-200 font-semibold text-emerald-700">Đã bao gồm (Miễn phí)</td>
                  <td className="p-3 border border-gray-200">
                    Đóng gói chống sốc tiêu chuẩn vận chuyển đường dài, cài đặt hệ điều hành/ứng dụng văn phòng cơ bản và quay video kiểm tra ngoại hình, stress-test gửi Zalo theo yêu cầu.
                  </td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Phí vận chuyển / giao hàng</td>
                  <td className="p-3 border border-gray-200 font-semibold text-amber-700">Chưa bao gồm trong giá sản phẩm</td>
                  <td className="p-3 border border-gray-200">
                    Được tách riêng rõ ràng ở bước đặt hàng và xác nhận trước khi gửi. <strong>Miễn phí</strong> trong bán kính 10 km quanh cơ sở Hà Nội ({hanoiAddr}) hoặc đơn đạt ngưỡng miễn phí hiển thị khi đặt hàng; các địa chỉ khác có mức tham khảo <strong>100.000đ – 300.000đ</strong> tùy khoảng cách và phương thức giao.
                  </td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Nâng cấp linh kiện / dịch vụ ngoài gói</td>
                  <td className="p-3 border border-gray-200">Chưa bao gồm</td>
                  <td className="p-3 border border-gray-200">
                    Chỉ áp dụng khi khách hàng chủ động yêu cầu nâng cấp thêm RAM/SSD, mua thêm gói bảo hành mở rộng hoặc phụ kiện đi kèm. Luôn báo giá trước và chỉ thực hiện khi khách hàng đồng ý.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">3. Giá khuyến mãi và cơ chế xử lý thay đổi giá</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              Các chương trình ưu đãi (Hot Sale, Flash Sale, quà tặng kèm) công bố rõ giá niêm yết gốc, giá ưu đãi, thời gian áp dụng và điều kiện đi kèm.
            </li>
            <li>
              Tại thời điểm gửi đơn đặt hàng, hệ thống tự động đối soát lại giá bán và tổng thanh toán. Nếu có chênh lệch giá (ví dụ hết khung giờ khuyến mãi), website hiển thị bảng so sánh giá cũ – giá mới để khách hàng tự xác nhận trước khi gửi đơn.
            </li>
            <li>
              Trường hợp hiếm hoi phát sinh lỗi kỹ thuật hiển thị sai lệch nghiêm trọng về giá, CitiLap chủ động thông báo trung thực để khách hàng chọn mua theo giá đúng hoặc hủy đơn hoàn toàn miễn phí.
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-sm">
          <strong>Đầu mối giải đáp về giá và báo giá:</strong> Hotline <strong>{displayPhone}</strong> — Email: <strong>{email}</strong> (09:00 – 20:00, Thứ Hai – Thứ Bảy).
        </div>
      </section>
    </PolicyLayout>
  );
}
