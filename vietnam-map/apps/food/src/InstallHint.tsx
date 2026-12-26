import { useState } from 'react';

const KEY = 'food-install-hint';
/** iPhone, iPad không tự mời cài web app, nên phải chỉ cách làm. iPadOS tự xưng là Mac nhưng có màn cảm ứng. */
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const dismissed = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

export function InstallHint() {
  const [show, setShow] = useState(() => ios && !installed && !dismissed());
  if (!show) return null;
  const close = () => { try { localStorage.setItem(KEY, '1'); } catch { /* chế độ riêng tư */ } setShow(false); };
  return (
    <section className="note install">
      <p><strong>Cài lên iPhone, iPad:</strong> mở trang này bằng Safari, bấm nút Chia sẻ, rồi chọn “Thêm vào MH chính”. Mở app từ biểu tượng mới rồi hãy bấm “Tải offline”.</p>
      <button onClick={close}>Đã hiểu</button>
    </section>
  );
}
