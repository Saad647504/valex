import type { Metadata } from "next";
import { Inter, Inter_Tight, Kalam } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/contexts/authcontext";
import { PerformanceProvider } from "@/contexts/performancecontext";
import { ProjectProvider } from "@/contexts/projectcontext";
import { TimerProvider } from "@/contexts/timercontext";
import { NotificationProvider } from "@/contexts/notificationcontext";
import WakingServerBanner from "@/components/shared/wakingserverbanner";
import DemoBanner from "@/components/shared/demobanner";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const interTight = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight" });
const kalam = Kalam({
  subsets: ["latin"],
  weight: ["300", "400", "700"],
  variable: "--font-handwriting"
});

export const metadata: Metadata = {
  metadataBase: new URL('https://valex-delta.vercel.app'),
  title: {
    default: 'Valex – Real-time project boards for small teams',
    template: '%s – Valex',
  },
  description: 'Drag-and-drop task boards that sync instantly across your team, with a focus timer and quick notes built in.',
  icons: {
    icon: ['/favicon.svg', '/favicon.ico'],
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
    <html lang="en" style={{ perspective: 'none' }}>
      <body
        className={`${inter.variable} ${interTight.variable} ${inter.className} ${kalam.variable} bg-bg text-ink`}
        style={{ perspective: 'none' }}
      >
        <WakingServerBanner />
        <PerformanceProvider>
          <AuthProvider>
            <ProjectProvider>
              <TimerProvider>
                <NotificationProvider>
                  <div className="relative z-10" style={{ perspective: 'none' }}>
                    {children}
                  </div>
                  <DemoBanner />
                </NotificationProvider>
              </TimerProvider>
            </ProjectProvider>
          </AuthProvider>
        </PerformanceProvider>
      </body>
    </html>
  );
}
