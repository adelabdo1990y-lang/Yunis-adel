import { useState } from 'react';
import { Download, Smartphone, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface Props {
  variant?: 'sidebar' | 'card';
}

export function PWAInstallButton({ variant = 'sidebar' }: Props) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          variant === 'sidebar'
            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
            : 'bg-[#0B192C] text-white hover:bg-[#132743]'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>تثبيت التطبيق على الجهاز</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          variant === 'sidebar'
            ? 'bg-white/10 text-white hover:bg-white/20'
            : 'border border-slate-300 text-[#0B192C] hover:bg-slate-50'
        }`}
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span>{isIOS ? 'تثبيت على iOS' : 'تثبيت كتطبيق'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          dir="rtl"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-6 text-[#0F172A] space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#0B192C]">
                تثبيت تطبيق الفرقة الثالثة
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="text-xs text-slate-600 leading-relaxed space-y-2">
                <p>لتثبيت التطبيق على هاتف iPhone أو iPad عبر متصفح Safari:</p>
                <ol className="list-decimal pr-4 space-y-1.5">
                  <li className="flex items-center gap-1.5">
                    <span>اضغط على أيقونة المشاركة</span>
                    <Share className="w-3.5 h-3.5 inline text-[#0B192C]" />
                    <span>في شريط المتصفح.</span>
                  </li>
                  <li>مرر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
                  <li>اضغط <strong>إضافة</strong> ليظهر التطبيق بأيقونة مستقلة ويعمل دون إنترنت.</li>
                </ol>
              </div>
            ) : (
              <div className="text-xs text-slate-600 leading-relaxed space-y-2">
                <p>لتثبيت النظام كتطبيق مستقل على الهاتف (Android) أو الحاسوب (Chrome / Edge):</p>
                <ol className="list-decimal pr-4 space-y-1.5">
                  <li>افتح التطبيق في المتصفح مباشرة (خارج الإطار المعاين إذا لزم).</li>
                  <li>من قائمة المتصفح اختر <strong>تثبيت التطبيق (Install App)</strong> أو <strong>الإضافة إلى الشاشة الرئيسية</strong>.</li>
                  <li>سيعمل التطبيق في نافذة مستقلة مع حفظ تلقائي عند انقطاع الإنترنت.</li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 bg-[#0B192C] text-white text-xs font-semibold rounded-lg hover:bg-[#132743] cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
