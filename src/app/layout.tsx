import "./globals.css";
export const metadata = { title: "Server Kontroller", description: "Monitoring VPS ringan" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="id"><body>{children}</body></html>; }
