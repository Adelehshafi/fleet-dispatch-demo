import { Modal } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

export function About({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={T("About this demo", "دربارهٔ این نمونه")} onClose={onClose}>
      <div className="space-y-3 p-5 leading-7">
        <h2 className="text-lg font-bold">{T("This page is a simulated demo", "این صفحه یک نمونهٔ شبیه‌سازی‌شده است")}</h2>
        <p>{T(<><strong>Real:</strong> the streets, one-way rules, tunnels, and names, from OpenStreetMap. Courier assignment, routing, tracking, hub areas, delivery codes, and payouts are also real code, running in your browser right now.</>, <><strong>واقعی:</strong> خیابان‌ها، یک‌طرفه‌ها، تونل‌ها و نام‌ها از OpenStreetMap. تخصیص سفیر، مسیریابی، ردیابی، محدودهٔ انبار، کد تحویل و تسویه هم کدی است که همین حالا در مرورگر شما اجرا می‌شود.</>)}</p>
        <p>{T(<><strong>Made up:</strong> the couriers, customers, stores, account numbers, and traffic. No text messages are sent, and no money is moved. Amounts are kept in Iranian rials and shown in US dollars at a sample rate.</>, <><strong>ساختگی:</strong> سفیرها، مشتری‌ها، فروشگاه‌ها، شماره‌حساب‌ها و ترافیک. هیچ پیامکی فرستاده و هیچ پولی جابه‌جا نمی‌شود.</>)}</p>
        <p>{T("Time runs 20 times faster than normal. You can slow it down or pause it from the top bar.", "زمان ۲۰ برابر سریع‌تر می‌گذرد. از نوار بالا می‌توانید آن را کند کنید یا نگه دارید.")}</p>
        <p className="text-soft">{T("Map data ", "داده‌های نقشه ")}<a className="underline underline-offset-4" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{T("© OpenStreetMap contributors", "© مشارکت‌کنندگان OpenStreetMap")}</a>{T(", under the ODbL license. The full code, the WebSocket server, and the tests are on ", "، با مجوز ODbL. کد کامل، سرور وب‌سوکت و آزمون‌ها در ")}<a className="underline underline-offset-4" href="https://github.com/Adelehshafi/fleet-dispatch-demo" target="_blank" rel="noreferrer">{T("GitHub", "گیت‌هاب")}</a>{T(".", " است.")}</p>
        <button type="button" className="button button-main" onClick={onClose}>{T("View the map", "دیدن نقشه")}</button>
      </div>
    </Modal>
  );
}
