import type { Metadata } from "next";
import { Inter, Inter_Tight, Kalam } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/contexts/authcontext";
import { PerformanceProvider } from "@/contexts/performancecontext";
import { ProjectProvider } from "@/contexts/projectcontext";
import { TimerProvider } from "@/contexts/timercontext";
import { NotificationProvider } from "@/contexts/notificationcontext";
import WakingServerBanner from "@/components/shared/wakingserverbanner";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const interTight = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight" });
const kalam = Kalam({
  subsets: ["latin"],
  weight: ["300", "400", "700"],
  variable: "--font-handwriting"
});

export const metadata: Metadata = {
  title: {
    default: 'Valex – Task Management',
    template: '%s – Valex',
  },
  description: 'Professional task management for development teams',
  icons: {
    icon: ['/favicon.ico', '/favicon.svg', { url: '/favicon.png', type: 'image/png' }],
  },
  openGraph: {
    title: 'Valex – Task Management',
    description: 'Professional task management for development teams',
    url: '/',
    siteName: 'Valex',
    type: 'website',
    images: ['/og.svg'],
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
      <body className={`${inter.variable} ${interTight.variable} ${inter.className} ${kalam.variable} bg-bg text-ink`}>
        <WakingServerBanner />
        <PerformanceProvider>
          <AuthProvider>
            <ProjectProvider>
              <TimerProvider>
                <NotificationProvider>
                  <div className="relative z-10">
                    {children}
                  </div>
                </NotificationProvider>
              </TimerProvider>
            </ProjectProvider>
          </AuthProvider>
        </PerformanceProvider>
      </body>
    </html>
  );
}
