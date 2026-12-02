import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'PulseAttend Enterprise',
    short_name: 'PulseAttend',
    description: 'Enterprise Attendance & Workforce Management System',
    start_url: '/login',
    display: 'standalone',
    background_color: '#060913',
    theme_color: '#38bdf8',
    icons: [
      {
        src: '/favicon.ico',
        sizes: 'any',
        type: 'image/x-icon',
      },
    ],
  };
}

