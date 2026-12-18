import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

/** <img> for protected uploads: fetches with the bearer token and shows an object URL. */
export default function AuthedImage({ src, alt = '', fallback = null, ...rest }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let revoked = false, obj = null;
    setUrl(null); setFailed(false);
    if (!src) return undefined;
    api.blob(src).then((b) => { if (!revoked) { obj = URL.createObjectURL(b); setUrl(obj); } }).catch(() => !revoked && setFailed(true));
    return () => { revoked = true; if (obj) URL.revokeObjectURL(obj); };
  }, [src]);
  if (!src || failed) return fallback;
  if (!url) return <span className="img-placeholder skeleton" aria-hidden="true" />;
  return <img src={url} alt={alt} {...rest} />;
}
