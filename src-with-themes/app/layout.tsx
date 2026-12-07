import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/context/AppContext';
import AppLayout from '@/components/layout/AppLayout';
import AppPreloader from '@/components/layout/AppPreloader';
import localFont from "next/font/local";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";

const geist = localFont({
  src: './fonts/GeistVF.woff',
  weight: '100 900',
  variable: '--font-sans',
});

export const metadata: Metadata = {
  title: 'AWFIS HUB | MindLyft Enterprise Operations Platform',
  description:
    'Frontend architecture and interactive UI prototype for MindLyft enterprise operations, workforce, CRM, LMS, media, assets, and analytics.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Starts in light mode; AppContext adds the "dark" class when dark mode is switched on.
    <html lang="en" className={cn("font-sans", geist.variable)} suppressHydrationWarning>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <TooltipProvider>
          <AppProvider>
            <AppLayout>{children}</AppLayout>
          </AppProvider>
        </TooltipProvider>
        <AppPreloader />
      </body>
    </html>
  );
}
