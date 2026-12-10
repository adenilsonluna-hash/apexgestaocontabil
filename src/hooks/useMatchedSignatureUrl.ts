import { useEffect, useState } from 'react';
import { prepareSignatureDataUrlForBackground } from '../utils/documentSignaturePipeline';

/**
 * Normalizes any newly uploaded or previously saved manual signature data URL
 * so its background seamlessly matches the exact RGB color of the receipt/document canvas.
 */
export function useMatchedSignatureUrl(
  rawUrl?: string,
  backgroundRgb: [number, number, number] | null = [255, 255, 255],
): string | undefined {
  const [matchedUrl, setMatchedUrl] = useState<string | undefined>(rawUrl);
  const bgKey = backgroundRgb ? backgroundRgb.join(',') : 'transparent';

  useEffect(() => {
    const trimmed = rawUrl?.trim();
    if (!trimmed) {
      setMatchedUrl(undefined);
      return;
    }

    let cancelled = false;
    void prepareSignatureDataUrlForBackground(trimmed, {
      fillBackgroundRgb: backgroundRgb,
    }).then((cleaned) => {
      if (!cancelled) {
        setMatchedUrl(cleaned || trimmed);
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawUrl, bgKey]);

  return matchedUrl;
}
