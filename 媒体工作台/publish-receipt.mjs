export function isCreationResponse(response, request) {
  // 平台 2026-11 实测：创建/草稿接口返回 201 Created，因此接受任意 2xx
  if (!(response.status >= 200 && response.status < 300) || request?.method !== 'POST') return false;
  const url = new URL(response.url);
  return url.origin === 'https://channels.weixin.qq.com' &&
    /\/(?:post_create|post_publish|create_post|publish_post|publish)\/?$/.test(url.pathname);
}

export function acceptedBody(body) {
  try {
    const text = body.base64Encoded ? Buffer.from(body.body, 'base64').toString() : body.body;
    return JSON.parse(text)?.errCode === 0;
  } catch { return false; }
}
