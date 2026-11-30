import type { Metadata } from "next";
import Link from "next/link";
import PolicyLayout from "@/components/policy/PolicyLayout";
import { businessProfile } from "@/config/business-profile";
import { getStorefrontSettings } from "@/server/services/storefront-cms.service";
import {
  formatSeoTitle,
  generateBreadcrumbJsonLd,
  serializeJsonLd,
} from "@/lib/seo-helpers";

const pageDescription =
  "Phương thức tiếp nhận và giải quyết phản ánh, yêu cầu, khiếu nại tại CitiLap theo Điều 7 Nghị định 248/2026/NĐ-CP: kênh trực tuyến 24/7, quy trình 4 bước và thời hạn xử lý minh bạch.";

export const metadata: Metadata = {
  title: formatSeoTitle("Tiếp nhận và giải quyết phản ánh, khiếu nại"),
  description: pageDescription,
  alternates: { canonical: `${businessProfile.canonicalSiteUrl}/giai-quyet-khieu-nai` },
};

export default async function ComplaintPolicyPage() {
  const settings = await getStorefrontSettings().catch(() => null);
  const displayPhone = settings?.storePhone || businessProfile.displayPhone;
  const bacNinhPhone = settings?.storePhoneBacNinh || businessProfile.locations[1].displayPhone;
  const email = settings?.storeEmail || businessProfile.email;
  const hanoiAddr = settings?.addressHanoi || businessProfile.locations[0].address;
  const bacNinhAddr = settings?.addressBacNinh || businessProfile.locations[1].address;
  const zaloUrl = settings?.zaloUrl || businessProfile.socialProfiles.zalo;
  const fbUrl = settings?.facebookUrl || businessProfile.socialProfiles.facebook;

  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: "Trang chủ", href: "/" },
    { name: "Tiếp nhận và giải quyết khiếu nại", href: "/giai-quyet-khieu-nai" },
  ]);

  return (
    <PolicyLayout
      currentSlug="giai-quyet-khieu-nai"
      title="Phương thức tiếp nhận và giải quyết phản ánh, yêu cầu, khiếu nại"
      subtitle="Công khai các kênh tiếp nhận trực tuyến, quy trình xử lý, thời hạn giải quyết và công cụ hỗ trợ tranh chấp theo Điều 7 Nghị định 248/2026/NĐ-CP"
      isPublished={true}
      lastUpdated="30/11/2026"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <section className="space-y-6">
        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">1. Phạm vi tiếp nhận</h2>
          <p className="text-sm leading-relaxed">
            Hộ Kinh Doanh Citi Lap (<strong>CitiLap</strong>) tiếp nhận và giải quyết mọi phản ánh, yêu cầu, khiếu nại của khách hàng liên quan đến: chất lượng sản phẩm, thông số cấu hình, tình trạng thực tế, giá bán, thanh toán, vận chuyển – đồng kiểm, đổi trả, hoàn tiền, bảo hành, thái độ phục vụ và bảo vệ dữ liệu cá nhân.
          </p>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">2. Các kênh tiếp nhận chính thức (có phương thức trực tuyến 24/7)</h2>
          <div className="overflow-x-auto my-3">
            <table className="w-full text-left border-collapse border border-gray-200 text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-100 text-gray-800">
                  <th className="p-3 border border-gray-200">Kênh tiếp nhận</th>
                  <th className="p-3 border border-gray-200">Thông tin liên hệ</th>
                  <th className="p-3 border border-gray-200">Thời gian hoạt động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Biểu mẫu trực tuyến</td>
                  <td className="p-3 border border-gray-200">
                    Trang <Link href="/lien-he" className="text-blue-600 underline">Liên hệ trực tuyến</Link> và nút &ldquo;Yêu cầu gọi lại&rdquo; trên website
                  </td>
                  <td className="p-3 border border-gray-200">Tiếp nhận 24/7; xử lý trong giờ làm việc</td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Email chính thức</td>
                  <td className="p-3 border border-gray-200"><strong>{email}</strong></td>
                  <td className="p-3 border border-gray-200">Tiếp nhận 24/7; phản hồi 04 – 24 giờ làm việc</td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Nhắn tin trực tuyến</td>
                  <td className="p-3 border border-gray-200">
                    Zalo: <a href={zaloUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">{displayPhone}</a> ·{" "}
                    Facebook: <a href={fbUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">fb.com/citilap</a>
                  </td>
                  <td className="p-3 border border-gray-200">09:00 – 20:00, Thứ Hai – Thứ Bảy</td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Tổng đài Hotline</td>
                  <td className="p-3 border border-gray-200">
                    <strong>{displayPhone}</strong> (Hà Nội &amp; Toàn quốc) · {bacNinhPhone} (Bắc Ninh)
                  </td>
                  <td className="p-3 border border-gray-200">09:00 – 20:00, Thứ Hai – Thứ Bảy (Chủ nhật hẹn trước)</td>
                </tr>
                <tr>
                  <td className="p-3 border border-gray-200 font-semibold">Trực tiếp tại cơ sở</td>
                  <td className="p-3 border border-gray-200">
                    Hà Nội: {hanoiAddr}<br />
                    Bắc Ninh: {bacNinhAddr}
                  </td>
                  <td className="p-3 border border-gray-200">09:00 – 20:00, Thứ Hai – Thứ Bảy (Chủ nhật hẹn trước)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">3. Trình tự, thủ tục và thời hạn giải quyết</h2>
          <ol className="list-decimal pl-5 space-y-2.5 text-sm">
            <li>
              <strong>Bước 1 — Tiếp nhận &amp; xác nhận (01 – 04 giờ làm việc, tối đa 24 giờ):</strong> Khách hàng cung cấp mã đơn hàng/số điện thoại, nội dung phản ánh và ảnh/video (nếu có). Bộ phận CSKH ghi nhận lên hệ thống và phản hồi xác nhận tiếp nhận. <em>CitiLap không dùng việc thiếu video mở hộp làm căn cứ duy nhất từ chối khiếu nại chính đáng.</em>
            </li>
            <li>
              <strong>Bước 2 — Kiểm tra, xác minh nguyên nhân (01 – 03 ngày làm việc):</strong> Đối chiếu hồ sơ đơn hàng, kiểm tra kỹ thuật trực tiếp thiết bị hoặc làm việc với đơn vị vận chuyển; lập biên bản hoặc xác nhận kết quả rõ ràng bằng văn bản/tin nhắn.
            </li>
            <li>
              <strong>Bước 3 — Thống nhất phương án giải quyết (tối đa 05 – 07 ngày làm việc):</strong> Trao đổi minh bạch và chốt phương án xử lý phù hợp (đổi sản phẩm tương đương, bảo hành, hoàn tiền, bù phụ kiện hoặc điều chỉnh chi phí).
            </li>
            <li>
              <strong>Bước 4 — Thực hiện khắc phục và đóng hồ sơ:</strong> Tiến hành đổi trả, bảo hành hoặc hoàn tiền (thời hạn hoàn tiền tối đa <strong>07 ngày làm việc</strong> kể từ khi thống nhất phương án) và xác nhận hoàn tất.
            </li>
          </ol>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">4. Biện pháp, công cụ hỗ trợ giải quyết tranh chấp</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              Hệ thống <Link href="/order-tracking" className="text-blue-600 underline">Tra cứu đơn hàng trực tuyến</Link>, mã xác nhận đơn, phiếu giao hàng, biên bản kiểm tra kỹ thuật và lịch sử trao đổi điện tử được lưu trữ đầy đủ để đối chiếu khách quan.
            </li>
            <li>
              Với sự cố phát sinh trong vận chuyển, CitiLap trực tiếp làm việc với đơn vị logistics để bảo vệ quyền lợi khách hàng.
            </li>
            <li>
              Mọi tranh chấp ưu tiên giải quyết qua thương lượng, hòa giải thiện chí. Trường hợp không đạt được thỏa thuận, khách hàng có đầy đủ quyền yêu cầu Hội Bảo vệ quyền lợi người tiêu dùng, cơ quan quản lý nhà nước có thẩm quyền hoặc Tòa án nhân dân giải quyết theo quy định pháp luật.
            </li>
          </ul>
        </div>
      </section>
    </PolicyLayout>
  );
}
