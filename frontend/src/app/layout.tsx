import type { Metadata } from "next";
import Providers from "./providers";

export const metadata: Metadata = {
  metadataBase: new URL('https://valex-delta.vercel.app'),
  title: {
    default: 'Valex – Real-time project boards for small teams',
    template: '%s – Valex',
  },
  description: 'Drag-and-drop task boards that sync instantly across your team, with a focus timer and quick notes built in.',
  icons: {
    icon: ['/favicon.svg', '/favicon.ico'],
    apple: '/apple-icon.png',
  },
  openGraph: {
    title: 'Valex – Real-time project boards for small teams',
    description: 'Drag-and-drop task boards that sync instantly across your team, with a focus timer and quick notes built in.',
    url: '/',
    siteName: 'Valex',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Valex – Real-time project boards for small teams',
    description: 'Drag-and-drop task boards that sync instantly across your team, with a focus timer and quick notes built in.',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
