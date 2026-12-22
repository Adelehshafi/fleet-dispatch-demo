import { Modal } from "../ui.tsx";

export function About({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="دربارهٔ این نمونه" onClose={onClose}>
      <div className="space-y-3 p-5 leading-7">
        <h2 className="text-lg font-bold">این صفحه یک نمونهٔ شبیه‌سازی‌شده است</h2>
        <p><strong>واقعی:</strong> خیابان‌ها، یک‌طرفه‌ها، تونل‌ها و نام‌ها از OpenStreetMap. تخصیص سفیر، مسیریابی، ردیابی، محدودهٔ انبار، کد تحویل و تسویه هم کدی است که همین حالا در مرورگر شما اجرا می‌شود.</p>
        <p><strong>ساختگی:</strong> سفیرها، مشتری‌ها، فروشگاه‌ها، شماره‌حساب‌ها و ترافیک. هیچ پیامکی فرستاده و هیچ پولی جابه‌جا نمی‌شود.</p>
        <p>زمان ۲۰ برابر سریع‌تر می‌گذرد. از نوار بالا می‌توانید آن را کند کنید یا نگه دارید.</p>
        <p className="text-soft">داده‌های نقشه <a className="underline underline-offset-4" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© مشارکت‌کنندگان OpenStreetMap</a>، با مجوز ODbL. کد کامل، سرور وب‌سوکت و آزمون‌ها در <a className="underline underline-offset-4" href="https://github.com/Adelehshafi/fleet-dispatch-demo" target="_blank" rel="noreferrer">گیت‌هاب</a> است.</p>
        <button type="button" className="button button-main" onClick={onClose}>دیدن نقشه</button>
      </div>
    </Modal>
  );
}
