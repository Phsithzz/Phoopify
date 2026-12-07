// Placeholder configuration so getEnv() validates during tests. No real service is called:
// the database is an in-memory PGlite and Clerk, Polar and Stream are mocked per test file.
const testEnv: Record<string, string> = {
  NODE_ENV: "test",
  DATABASE_URL: "postgres://unused-in-tests",
  CLERK_PUBLISHABLE_KEY: "pk_test_placeholder",
  CLERK_SECRET_KEY: "sk_test_placeholder",
  FRONTEND_URL: "http://localhost:5173",
  POLAR_ACCESS_TOKEN: "polar_test_token",
  POLAR_WEBHOOK_SECRET: "whsec_dGVzdC1wb2xhci13ZWJob29rLXNlY3JldC0xMjM0NQ==",
  POLAR_CHECKOUT_PRODUCT_ID: "11111111-1111-4111-8111-111111111111",
  STREAM_API_KEY: "stream_key",
  STREAM_API_SECRET: "stream_secret",
  IMAGEKIT_PUBLIC_KEY: "public_test",
  IMAGEKIT_PRIVATE_KEY: "private_test",
  IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/test",
};

for (const [key, value] of Object.entries(testEnv)) {
  process.env[key] = value;
}
