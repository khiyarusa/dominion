import { useState } from "react";
import { fa } from "./format";

const STEPS = [
  {
    title: "کشور تو، مسئولیت تو",
    body: "خزانه، پایداری و منابع را از همین‌جا می‌بینی. واحد پول مشترک «اعتبار» است و ارزش پول ملی روی درآمد و هزینهٔ جنگ اثر می‌گذارد.",
    art: "treasury",
  },
  {
    title: "اول انرژی، بعد صنعت",
    body: "بدون برق، فولاد تولید نمی‌شود؛ بدون فولاد، ساخت‌وساز و ارتش متوقف می‌شود. نیروگاه و کارخانه را در اقتصاد بساز.",
    art: "grid",
  },
  {
    title: "ارتش بازدارنده",
    body: "یگان‌ها آمادگی و سوخت می‌خواهند. جنگ گران است و ارز ضعیف آن را گران‌تر می‌کند. قبل از حمله، تأمین را بسنج.",
    art: "army",
  },
  {
    title: "بازار و میز مذاکره",
    body: "کمبود را از بازار بخر، مازاد را بفروش و با پیمان عدم تعرض یا آتش‌بس، جبهه‌های خطرناک را بخوابان.",
    art: "diplomacy",
  },
];

export function Tutorial({ country, onDone }: { country: string; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const s = STEPS[step]!;
  const last = step === STEPS.length - 1;
  return (
    <div className="tut">
      <div className="tut-top">
        <div className="brand-mark">W3</div>
        <div style={{ flex: 1 }}>
          <div className="eyebrow">FIRST COMMAND</div>
          <div className="tut-country">{country}</div>
        </div>
        <button className="btn sm ghost" onClick={onDone}>رد کردن</button>
      </div>

      <div className={`tut-art art-${s.art}`} key={s.art}>
        <div className="orb o1" />
        <div className="orb o2" />
        <div className="orb o3" />
        <div className="ring r1" />
        <div className="ring r2" />
        <div className="tut-icon">{s.art === "treasury" ? "◈" : s.art === "grid" ? "⚡" : s.art === "army" ? "◆" : "✳"}</div>
      </div>

      <div className="tut-body">
        <div className="tut-step">مرحلهٔ {fa(step + 1)}</div>
        <h1>{s.title}</h1>
        <p>{s.body}</p>
      </div>

      <div className="tut-foot">
        <div className="tut-dots">
          {STEPS.map((_, i) => <i key={i} className={i === step ? "on" : i < step ? "done" : ""} />)}
        </div>
        <div className="btn-row" style={{ maxWidth: 320 }}>
          {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}>قبلی</button>}
          <button className="btn primary" onClick={() => (last ? onDone() : setStep(step + 1))}>{last ? "ورود به فرماندهی" : "بعدی"}</button>
        </div>
      </div>
    </div>
  );
}
