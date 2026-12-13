/** @type {import('next').NextConfig} */
const origin = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : '';
const csp = [
  "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
  "form-action 'self'", "worker-src 'self' blob:", "font-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'", "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' blob: data: " + origin, "img-src 'self' data: blob: " + origin
].join('; ');
module.exports = {
  poweredByHeader: false,
  async headers() {
    const headers = [
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=(), payment=()'}
    ];
    // Next 14 static pages include inline hydration scripts. Dev HMR needs eval.
    if(process.env.NODE_ENV==='production')headers.push({key:'Content-Security-Policy',value:csp});
    return [{source:'/:path*',headers}];
  },
  webpack(config) {
    config.resolve.alias.canvas = false;
    return config;
  }
};
