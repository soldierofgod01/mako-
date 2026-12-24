module.exports = {
  reactStrictMode: true,
  // The features page is cut until launch; old links land on the homepage. Temporary, because it may come back.
  async redirects() { return [{ source: "/features", destination: "/", permanent: false }] },
}
