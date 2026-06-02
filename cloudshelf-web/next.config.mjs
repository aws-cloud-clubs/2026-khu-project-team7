/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.CLOUDSHELF_DIST_DIR ?? ".next",
  output: "standalone"
};

export default nextConfig;
