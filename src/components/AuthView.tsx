import { useState } from 'react';
import {
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { ShieldCheck, Lock, Mail, KeyRound, AlertCircle, CheckCircle2 } from 'lucide-react';
import { auth } from '../firebase';
import { PWAInstallButton } from './PWAInstallButton';

export function AuthView() {
  const [mode, setMode] = useState<'google' | 'email' | 'reset'>('google');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  async function handleGoogleLogin() {
    setErrorMsg('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(`تعذر تسجيل الدخول عبر حساب Google: ${msg}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'مزود البريد الإلكتروني وكلمة المرور غير مفعل حالياً في Firebase Console (Authentication > Sign-in method). استخدم الدخول بحساب Google أو فعّل مزود Email/Password من لوحة Firebase.'
        );
      } else {
        setErrorMsg(`بيانات الدخول غير صحيحة أو الحساب معطل: ${msg}`);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!email.trim()) {
      setErrorMsg('يرجى إدخال البريد الإلكتروني أولاً.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSuccessMsg('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.');
    } catch (err) {
      setErrorMsg(`تعذر إرسال رابط إعادة التعيين: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B192C] flex items-stretch" dir="rtl">
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12 bg-[#F4F6F9]">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-4 mb-8 pb-6 border-b border-slate-200">
            <img
              src="/src/assets/images/division_emblem_1796827727930.jpg"
              alt="شعار الفرقة الثالثة"
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <div>
              <h1 className="text-xl font-bold text-[#0B192C] leading-snug">
                قوات الطوارئ اليمنية – الفرقة الثالثة
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                منظومة التحضير اليومي وإدارة القوى البشرية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('google');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'google'
                  ? 'bg-white text-[#0B192C] shadow-sm'
                  : 'text-slate-600 hover:text-[#0B192C]'
              }`}
            >
              الدخول الموحد (Google)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('email');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'email'
                  ? 'bg-white text-[#0B192C] shadow-sm'
                  : 'text-slate-600 hover:text-[#0B192C]'
              }`}
            >
              البريد وكلمة المرور
            </button>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs leading-relaxed flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs leading-relaxed flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'google' && (
            <div className="space-y-5">
              <p className="text-sm text-slate-600 leading-relaxed">
                سجّل الدخول باستخدام حسابك المعتمد للوصول إلى سجل التحضير اليومي ولوحة العمليات حسب صلاحياتك المخصصة.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full flex items-center justify-center gap-3 py-3 px-4 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-[#132743] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-5 h-5" />
                <span>{loading ? 'جاري التحقق من الهوية...' : 'تسجيل الدخول بحساب Google المعتمد'}</span>
              </button>
              <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-2.5">
                <PWAInstallButton variant="card" />
                <p>التحقق الثنائي ومطابقة البريد مفعلة تلقائياً على مستوى قاعدة البيانات.</p>
                <p>يدعم النظام العمل دون إنترنت والمزامنة التلقائية عبر الشبكة المحلية.</p>
              </div>
            </div>
          )}

          {mode === 'email' && (
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  البريد الإلكتروني الرسمي
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="officer@third-division.ye"
                    className="w-full pr-10 pl-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B192C]"
                    dir="ltr"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pr-10 pl-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B192C]"
                    dir="ltr"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-[#132743] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loading ? 'جاري الدخول...' : 'دخول إلى النظام'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setErrorMsg('');
                }}
                className="w-full text-center text-xs font-medium text-slate-600 hover:text-[#0B192C] py-1"
              >
                نسيت كلمة المرور؟ إعادة التعيين
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  البريد الإلكتروني لإرسال رابط التعيين
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="officer@third-division.ye"
                    className="w-full pr-10 pl-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B192C]"
                    dir="ltr"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-[#132743] disabled:opacity-60 transition-colors"
              >
                {loading ? 'جاري الإرسال...' : 'إرسال رابط إعادة التعيين'}
              </button>
              <button
                type="button"
                onClick={() => setMode('email')}
                className="w-full text-center text-xs font-medium text-slate-600 hover:text-[#0B192C] py-1"
              >
                العودة إلى تسجيل الدخول
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="hidden lg:flex lg:w-[48%] relative bg-[#0B192C] overflow-hidden flex-col justify-between p-12 text-white">
        <img
          src="/src/assets/images/command_hq_banner_1796827728344.jpg"
          alt="مركز القيادة والعمليات"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="relative z-10">
          <div className="text-xs text-slate-300 font-medium mb-3">
            النظام الموحد للتحضير والرقابة الميدانية
          </div>
          <h2 className="text-3xl font-bold leading-tight max-w-md">
            انضباط رقمي متكامل عبر الهواتف واللوحة المركزية والشبكة المحلية
          </h2>
        </div>

        <div className="relative z-10 grid grid-cols-2 gap-6 pt-8 border-t border-white/15">
          <div>
            <div className="text-sm font-semibold text-white">الفترات الثلاث المعتمدة</div>
            <div className="text-xs text-slate-300 mt-1">
              تحضير صباحي ومسائي وليلي مع منع التكرار والاعتماد الإداري.
            </div>
          </div>
          <div>
            <div className="text-sm font-semibold text-white">تشغيل دون إنترنت</div>
            <div className="text-xs text-slate-300 mt-1">
              حفظ محلي فوري ومزامنة تلقائية عبر LAN Gateway وCloud Firestore.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
