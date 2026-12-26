import { useEffect, useState } from 'react';
import { blobs } from '~/client/blobs';

/** A picture of a photo that is kept in this browser until it is sent. */
export function useBlobUrl(id: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let gone = false;
    void blobs.get(id).then((b) => {
      if (!b || gone) return;
      made = URL.createObjectURL(b);
      setUrl(made);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return url;
}
