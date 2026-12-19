import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { AudioProvider } from "./context/AudioContext";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { StudioTopBar } from "./components/layout/StudioTopBar";
import { CommandPalette } from "./components/ui/CommandPalette";
import { LotMapPage } from "./pages/LotMapPage";
import { LotDetailPage } from "./pages/LotDetailPage";
import { CatalogPage } from "./pages/CatalogPage";
import { LoginPage } from "./pages/LoginPage";
import { BidderDashboardPage } from "./pages/BidderDashboardPage";
import { ConsignorPage } from "./pages/ConsignorPage";
import { AdminPage } from "./pages/AdminPage";
import { VerifyCertificatePage } from "./pages/VerifyCertificatePage";

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AudioProvider>
          <AuthProvider>
            <ToastProvider>
              <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                <StudioTopBar />
                <CommandPalette />
                <Routes>
                  {/* Full-bleed interactive Lot Location Map Explorer */}
                  <Route path="/" element={<LotMapPage />} />
                  {/* Magazine-grade editorial Lot Detail + framed 3D Glass Vitrine */}
                  <Route path="/lots/:lotId" element={<LotDetailPage />} />
                  {/* Public SHA-256 Certificate Verification Page */}
                  <Route
                    path="/verify/:certHash"
                    element={
                      <main className="pt-16">
                        <VerifyCertificatePage />
                      </main>
                    }
                  />
                  {/* Clean editorial secondary pages */}
                  <Route
                    path="/catalog"
                    element={
                      <main className="pt-16">
                        <CatalogPage />
                      </main>
                    }
                  />
                  <Route
                    path="/login"
                    element={
                      <main className="pt-16">
                        <LoginPage />
                      </main>
                    }
                  />
                  <Route
                    path="/dashboard"
                    element={
                      <main className="pt-16">
                        <BidderDashboardPage />
                      </main>
                    }
                  />
                  <Route
                    path="/consignor"
                    element={
                      <main className="pt-16">
                        <ConsignorPage />
                      </main>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <main className="pt-16">
                        <AdminPage />
                      </main>
                    }
                  />
                  <Route path="*" element={<LotMapPage />} />
                </Routes>
              </div>
            </ToastProvider>
          </AuthProvider>
        </AudioProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
