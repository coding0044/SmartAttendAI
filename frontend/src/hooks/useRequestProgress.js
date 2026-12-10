import { useCallback, useEffect, useRef, useState } from "react";

export default function useRequestProgress() {
  const [progress, setProgress] = useState(0);
  const frame = useRef(0);
  const startedAt = useRef(0);

  const advance = useCallback((now) => {
    const elapsed = now - startedAt.current;
    setProgress(Math.min(94, Math.round(1 + 94 * (1 - Math.exp(-elapsed / 4500)))));
    frame.current = requestAnimationFrame(advance);
  }, []);

  const begin = useCallback(() => {
    cancelAnimationFrame(frame.current);
    startedAt.current = performance.now();
    setProgress(1);
    frame.current = requestAnimationFrame(advance);
  }, [advance]);

  const finish = useCallback(() => {
    cancelAnimationFrame(frame.current);
    setProgress(100);
  }, []);

  const reset = useCallback(() => {
    cancelAnimationFrame(frame.current);
    setProgress(0);
  }, []);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return { progress, begin, finish, reset };
}
