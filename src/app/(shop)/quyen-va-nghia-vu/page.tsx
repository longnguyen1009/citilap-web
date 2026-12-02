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
  "Quyền và nghĩa vụ của các bên (Chủ quản nền tảng Hộ Kinh Doanh Citi Lap và Khách hàng / Người mua) theo Điều 6 Nghị định số 248/2026/NĐ-CP ngày 30/6/2026.";

export const metadata: Metadata = {
  title: formatSeoTitle("Quyền và nghĩa vụ của các bên"),
  description: pageDescription,
  alternates: { canonical: `${businessProfile.canonicalSiteUrl}/quyen-va-nghia-vu` },
};

export default async function RightsAndObligationsPage() {
  const settings = await getStorefrontSettings().catch(() => null);
  const displayPhone = settings?.storePhone || businessProfile.displayPhone;
  const email = settings?.storeEmail || businessProfile.email;
  const hanoiAddr = settings?.addressHanoi || businessProfile.locations[0].address;
  const legalName = settings?.legalBusinessName?.trim() || "HỘ KINH DOANH CITI LAP";
  const regNumber = settings?.businessRegistrationNumber?.trim() || "01D8053589";

  const breadcrumbJsonLd = generateBreadcrumbJsonLd([
    { name: "Trang chủ", href: "/" },
    { name: "Quyền và nghĩa vụ của các bên", href: "/quyen-va-nghia-vu" },
  ]);

  return (
    <PolicyLayout
      currentSlug="quyen-va-nghia-vu"
      title="Quyền và nghĩa vụ của các bên"
      subtitle="Công khai quyền và nghĩa vụ của Chủ quản nền tảng thương mại điện tử và Khách hàng theo Điều 6 Nghị định số 248/2026/NĐ-CP ngày 30/6/2026"
      isPublished={true}
      lastUpdated="02/12/2026"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <section className="space-y-6">
        <p className="text-sm leading-relaxed">
          Thực hiện quy định tại <strong>Điều 6 Nghị định số 248/2026/NĐ-CP ngày 30/6/2026</strong> của Chính phủ quy định chi tiết một số điều của Luật Thương mại điện tử, <strong>{legalName}</strong> (Mã số ĐKHKD / MST: <strong>{regNumber}</strong>), chủ quản nền tảng thương mại điện tử kinh doanh trực tiếp <strong>https://citilap.vn</strong>, công khai quyền và nghĩa vụ của các bên tham gia giao dịch như sau:
        </p>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">
            1. Quyền của Chủ quản nền tảng thương mại điện tử ({legalName})
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              Yêu cầu khách hàng cung cấp đầy đủ, chính xác và trung thực thông tin liên hệ, địa chỉ giao nhận và phương thức thanh toán để phục vụ việc xác nhận và thực hiện đơn hàng.
            </li>
            <li>
              Kiểm tra, xác minh tính hợp lệ của đơn hàng, tình trạng tồn kho thực tế và thỏa thuận lại thời gian giao nhận với khách hàng trước khi xuất kho.
            </li>
            <li>
              Từ chối hoặc hủy bỏ các yêu cầu đặt hàng có dấu hiệu giả mạo, sai thông tin liên hệ (không thể liên hệ quá 03 lần trong 24 giờ), vi phạm điều kiện cung cấp hàng hóa hoặc có hành vi phá hoại, gây rối hệ thống.
            </li>
            <li>
              Điều chỉnh giá bán, chương trình khuyến mãi, danh mục sản phẩm và cập nhật quy chế/chính sách hoạt động của nền tảng cho các giao dịch trong tương lai mà không ảnh hưởng đến các đơn hàng đã được xác nhận trước đó.
            </li>
            <li>
              Yêu cầu khách hàng thanh toán đầy đủ giá trị đơn hàng và các chi phí đã thỏa thuận (nếu có) theo đúng phương thức thanh toán đã lựa chọn.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">
            2. Nghĩa vụ của Chủ quản nền tảng thương mại điện tử ({legalName})
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              Ban hành và công khai đầy đủ, rõ ràng, dễ tiếp cận bằng tiếng Việt các thông tin chủ quản nền tảng, điều kiện hoạt động, điều kiện giao dịch chung, chính sách giá, thanh toán, vận chuyển, đổi trả, hoàn tiền, bảo hành, bảo mật và cơ chế giải quyết khiếu nại theo quy định từ Điều 4 đến Điều 16 Nghị định 248/2026/NĐ-CP.
            </li>
            <li>
              Cung cấp thông tin trung thực, chính xác về hàng hóa (tên sản phẩm, cấu hình, tình trạng Mới 100% hay Like New/Đã qua sử dụng, giá bán, thuế và chi phí liên quan); không kinh doanh hàng giả, hàng nhập lậu, hàng cấm hoặc vi phạm quyền sở hữu trí tuệ.
            </li>
            <li>
              Giao đúng sản phẩm, đúng cấu hình, đủ phụ kiện và chứng từ mua bán/phiếu bảo hành theo đúng xác nhận đơn hàng; đảm bảo quyền đồng kiểm khi nhận hàng COD.
            </li>
            <li>
              Thực hiện đầy đủ nghĩa vụ bảo hành, đổi trả trong 07 ngày đầu nếu phát sinh lỗi kỹ thuật phần cứng/giao sai hàng và hoàn tiền đúng thời hạn cam kết (tối đa 07 ngày làm việc).
            </li>
            <li>
              Bảo vệ dữ liệu cá nhân của khách hàng theo{" "}
              <Link href="/chinh-sach-bao-mat" className="text-blue-600 underline">Chính sách bảo mật</Link>{" "}
              và Luật Bảo vệ dữ liệu cá nhân; không bán, trao đổi hoặc tiết lộ trái phép thông tin khách hàng.
            </li>
            <li>
              Tiếp nhận và giải quyết kịp thời, minh bạch mọi phản ánh, yêu cầu, khiếu nại của người tiêu dùng theo{" "}
              <Link href="/giai-quyet-khieu-nai" className="text-blue-600 underline">Phương thức tiếp nhận và giải quyết khiếu nại</Link>; tuân thủ đầy đủ nghĩa vụ thuế và phối hợp với cơ quan quản lý nhà nước có thẩm quyền khi có yêu cầu.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">
            3. Quyền của Khách hàng (Người mua)
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              Được cung cấp đầy đủ, minh bạch thông tin về sản phẩm, tình trạng thực tế của máy, gói bảo hành, tổng chi phí (bao gồm giá hàng hóa, thuế và phí vận chuyển nếu có) trước khi quyết định xác lập giao dịch.
            </li>
            <li>
              Được quyền mở hộp <strong>đồng kiểm</strong> ngoại hình, cấu hình, phụ kiện và tem bảo hành trước khi ký nhận và thanh toán đối với đơn giao hàng COD; được quyền từ chối nhận hàng không mất phí nếu hàng bị hư hại hoặc giao sai xác nhận.
            </li>
            <li>
              Được quyền yêu cầu sửa hoặc hủy đơn hàng miễn phí trước khi hàng được xuất kho/bàn giao vận chuyển.
            </li>
            <li>
              Được hưởng đầy đủ quyền đổi trả 1 đổi 1 trong 07 ngày đầu nếu lỗi kỹ thuật phần cứng do nhà sản xuất/giao sai cấu hình, quyền hoàn tiền khi không có sản phẩm thay thế phù hợp và quyền bảo hành đúng theo gói đã mua.
            </li>
            <li>
              Được bảo vệ thông tin cá nhân, yêu cầu truy cập, chỉnh sửa, rút lại sự đồng ý hoặc xóa dữ liệu cá nhân theo quy định pháp luật.
            </li>
            <li>
              Được quyền gửi phản ánh, khiếu nại qua các kênh trực tuyến/trực tiếp của CitiLap hoặc yêu cầu Hội Bảo vệ quyền lợi người tiêu dùng, cơ quan quản lý nhà nước, Tòa án có thẩm quyền giải quyết tranh chấp theo pháp luật.
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 mb-3">
            4. Nghĩa vụ của Khách hàng (Người mua)
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>
              Cung cấp trung thực, chính xác thông tin họ tên, số điện thoại và địa chỉ nhận hàng; đảm bảo đáp ứng điều kiện năng lực hành vi dân sự theo quy định pháp luật khi giao kết giao dịch.
            </li>
            <li>
              Đọc kỹ mô tả sản phẩm, tình trạng máy, gói bảo hành, tổng tiền và các điều kiện giao dịch trước khi xác nhận đặt hàng.
            </li>
            <li>
              Thực hiện thanh toán đầy đủ, đúng hạn theo phương thức thanh toán đã thỏa thuận; chỉ chuyển khoản vào tài khoản thụ hưởng chính thức do CitiLap công bố.
            </li>
            <li>
              Kiểm tra tình trạng kiện hàng khi nhận, bảo quản tem bảo hành, phụ kiện và chứng từ mua hàng để thuận tiện cho việc đối chiếu khi bảo hành hoặc đổi trả; sao lưu dữ liệu cá nhân trước khi bàn giao máy kiểm tra kỹ thuật.
            </li>
            <li>
              Tuân thủ quy định vận hành của nền tảng và pháp luật Việt Nam; không thực hiện hành vi đặt đơn giả mạo, gây rối, phát tán mã độc hoặc xâm phạm hoạt động bình thường của website <strong>citilap.vn</strong>.
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-sm space-y-1">
          <p className="font-bold text-blue-950">Thông tin liên hệ Chủ quản nền tảng:</p>
          <p><strong>{legalName}</strong> — Mã số ĐKHKD / MST: <strong>{regNumber}</strong></p>
          <p>Địa chỉ: {hanoiAddr}</p>
          <p>Hotline: <strong>{displayPhone}</strong> · Email: <strong>{email}</strong></p>
        </div>
      </section>
    </PolicyLayout>
  );
}
