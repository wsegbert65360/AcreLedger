import { useEffect, useMemo, useState } from 'react';

import { loadBundledFsaTracts, mergeBundledFsaTracts } from '@/lib/bundledFsaTracts';
import { useFarm } from '@/store/farmStore';

/** The farm's FSA tracts merged with the bundled tract files, for drawing field outlines. */
export function useMergedFsaTracts() {
  const { fsaTracts } = useFarm();
  const [bundledTracts, setBundledTracts] = useState<Awaited<ReturnType<typeof loadBundledFsaTracts>>>([]);

  useEffect(() => {
    let cancelled = false;
    loadBundledFsaTracts()
      .then(tracts => {
        if (!cancelled) setBundledTracts(tracts);
      })
      .catch(err => {
        console.error('[useMergedFsaTracts] Failed to load bundled FSA tracts:', err);
        if (!cancelled) setBundledTracts([]);
      });
    return () => { cancelled = true; };
  }, []);

  return useMemo(() => mergeBundledFsaTracts(fsaTracts, bundledTracts), [fsaTracts, bundledTracts]);
}
