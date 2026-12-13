import { useEffect, useRef } from 'react';

// On phones a page's result appears below its form, out of sight. When `value`
// changes to something truthy after the farmer has tapped or typed on the page,
// scroll the element holding `ref` into view, unless it is already near the top of
// the screen. Results loaded by the page itself on opening (a remembered crop or
// district) leave the scroll alone. Does nothing on wide screens, where the result
// sits beside the form.
export default function useRevealOnPhone(value) {
  const ref = useRef(null);
  const armed = useRef(false);

  useEffect(() => {
    const arm = () => { armed.current = true; };
    document.addEventListener('pointerdown', arm, true);
    document.addEventListener('keydown', arm, true);
    return () => {
      document.removeEventListener('pointerdown', arm, true);
      document.removeEventListener('keydown', arm, true);
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!value || !el || !armed.current) return;
    armed.current = false;
    if (!window.matchMedia?.('(max-width: 1023px)').matches) return;
    const top = el.getBoundingClientRect().top;
    if (top > 0 && top < window.innerHeight * 0.5) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo?.({ top: window.scrollY + top - 72, behavior: reduce ? 'auto' : 'smooth' });
  }, [value]);

  return ref;
}
