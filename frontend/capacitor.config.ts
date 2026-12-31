import type { CapacitorConfig } from '@capacitor/cli'

// Default: bundle the built web app (`webDir: dist`) into the iOS app and
// talk to the backend via VITE_API_BASE (baked in at web build time).
// For development you can instead load the deployed frontend directly:
//   CAPACITOR_SERVER_URL=https://your-scav-host:8080 npx cap sync ios
const serverUrl = process.env.CAPACITOR_SERVER_URL

const config: CapacitorConfig = {
  appId: 'io.github.tylern4.scav',
  appName: 'Scav',
  webDir: 'dist',
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: serverUrl.startsWith('http://'),
        },
      }
    : {}),
}

export default config
