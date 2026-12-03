/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  onDemandEntries: {
    maxInactiveAge: 120 * 1000,
    pagesBufferLength: 6,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts', '@base-ui/react'],
  },
  webpack: (config, { dev }) => {
    if (config.output) {
      config.output.chunkLoadTimeout = 300000;
    }
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: ['**/node_modules/**', '**/.git/**', '**/.next/**'],
      };
    }
    return config;
  },
};

export default nextConfig;
