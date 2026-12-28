/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  eslint: {
    // Permite que builds na Vercel/Render concluam com sucesso mesmo com avisos
    ignoreDuringBuilds: true,
  },
  webpack: (config, { isServer }) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': require('path').resolve(__dirname, 'src'),
      ...(!isServer ? { nodemailer: false } : {}),
    };
    return config;
  },
  async redirects() {
    return [
      // 0. Redirecionamento Canónico 301: Apex para WWW (wehosthere.com -> www.wehosthere.com)
      {
        source: '/:path*',
        has: [
          {
            type: 'host',
            value: 'wehosthere.com',
          },
        ],
        destination: 'https://www.wehosthere.com/:path*',
        permanent: true,
      },
    ];
  },
  async rewrites() {
    const isRender = process.env.RENDER === 'true';
    const isVercel = process.env.VERCEL === '1';
    const backendUrl = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL || 'https://wehosthere-backend.onrender.com';

    // No Render, as rotas de API executam localmente (evita loop infinito de proxy).
    // Na Vercel (produção), encaminhamos TODAS as APIs para o Render na fase `beforeFiles` (Edge CDN),
    // ANTES do Next.js inspecionar o sistema de arquivos local.
    // Isso garante que nenhuma Vercel Serverless Function seja instanciada ou execute CPU Fluid!
    const shouldProxyApi = !isRender && (isVercel || process.env.NODE_ENV === 'production' || process.env.PROXY_TO_RENDER === 'true');
    const apiRewrites = shouldProxyApi ? [
      {
        // Excluir rotas que fazem conexão SMTP de saída (send / external-accounts), assistente IA do Webmail,
        // Portfólio (mantém seeds e painel admin instantâneos sem cold start)
        // e Domain Tools (RDAP/WHOIS porta 43/DNS/HTTP/SSL), para correrem diretamente na Vercel
        // sempre sincronizadas com o deploy do frontend e sem hibernação/restrição de rede do Render.
        source: '/api/:path((?!webmail/send/?$|webmail/external-accounts/?$|webmail/branding/?$|ai/email-assistant/?$|portfolio/?$|loja(?:/.*)?$|affiliates(?:/.*)?$|agent(?:/.*)?$|mcp/?$|geo/?$|tools(?:/.*)?$|payments/methods/?$|admin/tools/?$|admin/affiliates(?:/.*)?$|admin/meetings(?:/.*)?$|admin/users(?:/.*)?$|admin/marketing(?:/.*)?$|marketing(?:/.*)?$|cron/domain-monitors/?$|cron/meeting-reminders/?$|cron/marketing-replies/?$).*)',
        destination: `${backendUrl}/api/:path`,
      },
    ] : [];

    return {
      beforeFiles: [
        ...apiRewrites,
      ],
      afterFiles: [
        {
          source: '/autodiscover/autodiscover.xml',
          destination: '/api/autodiscover',
        },
        {
          source: '/Autodiscover/Autodiscover.xml',
          destination: '/api/autodiscover',
        },
        {
          source: '/autodiscover/autodiscover.json',
          destination: '/api/autodiscover',
        },
        {
          source: '/Autodiscover/Autodiscover.json',
          destination: '/api/autodiscover',
        },
        {
          source: '/mail/config-v1.1.xml',
          destination: '/api/autoconfig',
        },
        {
          source: '/.well-known/autoconfig/mail/config-v1.1.xml',
          destination: '/api/autoconfig',
        },
      ],
      fallback: [
        // Roteamento de Subdomínio para Sites Gerados por IA (*.wehosthere.com)
        {
          source: '/((?!api|dashboard|admin|login|register|checkout|site|_next|favicon.ico).*)',
          has: [
            {
              type: 'host',
              value: '(?<subdomain>(?!(www|api|admin|mail|app|cpanel|webmail|staging|dev)$)[^.]+)\\.wehosthere\\.com',
            },
          ],
          destination: '/site/:subdomain/$1',
        },
        // Roteamento de Subdomínio para Desenvolvimento Local (*.localhost)
        {
          source: '/((?!api|dashboard|admin|login|register|checkout|site|_next|favicon.ico).*)',
          has: [
            {
              type: 'host',
              value: '(?<subdomain>(?!(www|api|admin|mail|app|cpanel|webmail|staging|dev)$)[^.]+)\\.localhost',
            },
          ],
          destination: '/site/:subdomain/$1',
        },
      ],
    };
  },
  async headers() {
    return [
      // Verificação Universal Links (iOS) e Digital Asset Links (Android)
      {
        source: '/.well-known/apple-app-site-association',
        headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        source: '/.well-known/assetlinks.json',
        headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      // CORS para APIs
      {
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Credentials', value: 'true' },
          { key: 'Access-Control-Allow-Origin', value: 'https://www.wehosthere.com' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,DELETE,PATCH,POST,PUT,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-internal-auth' },
        ],
      },
      // Cabeçalhos de Segurança Globais
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on'
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload'
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN'
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff'
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin'
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "object-src 'none'",
              "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://accounts.google.com https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://www.google.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: https: blob: https://res.cloudinary.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' https://api.resend.com https://ipapi.co https://nominatim.openstreetmap.org https://wehosthere.com https://www.wehosthere.com https://wehosthere-backend.onrender.com https://res.cloudinary.com https://www.google-analytics.com https://analytics.google.com https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://csi.gstatic.com https://*.google.com https://*.youtube.com https://*.googlevideo.com",
              "media-src 'self' blob: data: https: https://res.cloudinary.com https://*.googlevideo.com",
              "child-src 'self' blob: https://www.youtube.com https://youtube.com https://www.youtube-nocookie.com https://*.youtube.com https://*.youtube-nocookie.com https://player.vimeo.com https://*.vimeo.com https://drive.google.com https://*.googlevideo.com https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://www.openstreetmap.org",
              "frame-src 'self' blob: data: https://accounts.google.com https://www.googletagmanager.com https://www.youtube.com https://youtube.com https://www.youtube-nocookie.com https://*.youtube.com https://*.youtube-nocookie.com https://player.vimeo.com https://*.vimeo.com https://drive.google.com https://*.googlevideo.com https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://fundingchoicesmessages.google.com https://maps.google.com https://www.openstreetmap.org",
              "worker-src 'self' blob:",
              "frame-ancestors 'self'",
              "base-uri 'self'",
              "form-action 'self' https://accounts.google.com",
            ].join('; ')
          }
        ]
      }
    ]
  }
}

module.exports = nextConfig
