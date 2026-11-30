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
  "Các hình thức hỗ trợ trực tuyến tại CitiLap: yêu cầu gọi lại ngay trên website, chat Zalo, Facebook Messenger, biểu mẫu liên hệ 24/7, tra cứu đơn hàng và hỗ trợ kỹ thuật từ xa.";

export const metadata: Metadata = {
  title: formatSeoTitle("Hình thức hỗ trợ trực tuyến"),
  description: pageDescription,
  alternates: { canonical: `${businessProfile.canonicalSiteUrl}/ho-tro-truc-tuyen` },
};

export default async function OnlineSupportPage() {
  const settings = await getStorefrontSettings().catch(() => null);
  const displayPhone = settings?.storePhone || businessProfile.displayPhone;
  const email = settings?.storeEmail || businessProfile.email;
  const zaloUrl = settings?.zaloUrl || businessProfile.socialProfiles.zalo;
  const fbUrl = settings?.facebookUrl || businessProfile.socialProfiles.facebook;

  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: "Trang chủ", href: "/" },
    { name: "Hình thức hỗ trợ trực tuyến", href: "/ho-tro-truc-tuyen" },
  ]);

  return (
    <PolicyLayout
      currentSlug="ho-tro-truc-tuyen"
      title="Hình thức hỗ trợ trực tuyến"
      subtitle="Tổng hợp các kênh tư vấn, tra cứu đơn hàng và hỗ trợ kỹ thuật trực tuyến chính thức của CitiLap"
      isPublished={true}
      lastUpdated="30/11/2026"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <section className="space-y-6">
        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">1. Danh mục các kênh hỗ trợ trực tuyến chính thức</h2>
          <ul className="list-disc pl-5 space-y-2.5 text-sm">
            <li>
              <strong>Nút &ldquo;Yêu cầu gọi lại&rdquo; trực tiếp trên Website:</strong> Hiển thị ở góc phải màn hình trên tất cả các trang của <strong>citilap.vn</strong>. Khách hàng để lại họ tên, số điện thoại và chủ đề cần tư vấn; nhân viên gọi lại trong <strong>05 – 15 phút</strong> (trong giờ làm việc).
            </li>
            <li>
              <strong>Chat trực tuyến qua Zalo:</strong>{" "}
              <a href={zaloUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold underline">
                {zaloUrl}
              </a>{" "}
              (Số Zalo: <strong>{displayPhone}</strong>) — tư vấn 1-1 chọn cấu hình, gửi ảnh/video thực tế máy, video stress-test, gửi mã vận đơn và hướng dẫn kỹ thuật từ xa.
            </li>
            <li>
              <strong>Chat qua Facebook Messenger:</strong>{" "}
              <a href={fbUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold underline">
                {fbUrl}
              </a>{" "}
              — giải đáp nhanh về sản phẩm, ưu đãi và đặt lịch xem máy tại showroom Hà Nội / Bắc Ninh.
            </li>
            <li>
              <strong>Biểu mẫu Liên hệ trực tuyến 24/7:</strong>{" "}
              <Link href="/lien-he" className="text-blue-600 font-semibold underline">
                https://citilap.vn/lien-he
              </Link>{" "}
              — gửi yêu cầu báo giá, hỗ trợ bảo hành, đổi trả hoặc phản ánh, khiếu nại.
            </li>
            <li>
              <strong>Công cụ tự tra cứu trực tuyến:</strong>{" "}
              <Link href="/order-tracking" className="text-blue-600 underline">Tra cứu đơn hàng</Link>,{" "}
              <Link href="/chon-laptop" className="text-blue-600 underline">Gợi ý chọn laptop 1-1</Link>,{" "}
              <Link href="/cau-hoi-thuong-gap" className="text-blue-600 underline">Câu hỏi thường gặp</Link>.
            </li>
            <li>
              <strong>Hotline &amp; Email:</strong> Hotline <strong>{displayPhone}</strong> · Email <strong>{email}</strong>.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">2. Khung giờ hỗ trợ và thời gian phản hồi dự kiến</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li><strong>Giờ làm việc chính thức:</strong> 09:00 – 20:00, Thứ Hai – Thứ Bảy (Chủ nhật hỗ trợ trực tuyến theo khả năng trực và tiếp khách tại showroom theo lịch hẹn trước).</li>
            <li><strong>Yêu cầu gọi lại / Chat Zalo / Messenger:</strong> Phản hồi trong khoảng 05 – 30 phút (giờ làm việc).</li>
            <li><strong>Xác nhận đơn hàng mới:</strong> Trong vòng 01 – 04 giờ làm việc.</li>
            <li><strong>Email / Biểu mẫu liên hệ:</strong> Phản hồi trong vòng 04 – 24 giờ làm việc.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Cảnh báo an toàn:</strong> Nhân viên hỗ trợ trực tuyến của CitiLap chỉ liên hệ qua các kênh chính thức nêu trên và <strong>không bao giờ yêu cầu khách hàng cung cấp mã OTP, mật khẩu ngân hàng hay cài đặt ứng dụng lạ không rõ nguồn gốc</strong>.
        </div>
      </section>
    </PolicyLayout>
  );
}
