"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { DiagnosticRepository } from '@/lib/repositories/diagnostic-repository';
import { DiagnosticService } from '@/lib/services/diagnostic-service';
import { hasMinimumRole } from '@/lib/constants/roles';
import { HomePage } from '@/components/HomePage';
import { LoginPage } from '@/components/LoginPage';
import { HeroDashboard } from '@/components/HeroDashboard';
import { getOrgActivaId } from '@/lib/repositories/organization-repository';
import { DiagnosticInterface } from '@/components/DiagnosticInterface';
import { InvestorPortfolio } from '@/components/InvestorPortfolio';
import { NavigationSidebar } from '@/components/NavigationSidebar';
import { ValidadorProyectos } from '@/components/ValidadorProyectos';
import { SuperAdminDashboard } from '@/components/SuperAdminDashboard';
import { AdminDashboard } from '@/components/AdminDashboard';
import { GestorDashboard } from '@/components/GestorDashboard';
import { EdutechDashboard } from '@/components/EdutechDashboard';
import { OrganizationProfile } from '@/components/OrganizationProfile';
import { SimbiocreacionDashboard } from '@/components/SimbiocreacionDashboard';
import { SettingsDashboard } from '@/components/SettingsDashboard';
import { SeguimientoProyecto } from '@/components/SeguimientoProyecto';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { DiagnosticCompleted } from '@/components/DiagnosticCompleted';
import { LoadingScreen } from '@/components/LoadingScreen';
import type { DiagnosticResult } from '@/lib/types/database';

type ViewType =
  | 'hero' | 'diagnostic' | 'portfolio' | 'validator' | 'edutech'
  | 'organization' | 'simbiocreacion'
  | 'notifications' | 'settings'
  | 'superadmin' | 'admin' | 'gestor' | 'seguimiento';

export default function Page() {
  const { user, profile, loading, signOut } = useAuth();
  const [showLogin, setShowLogin] = useState(false);
  const [currentView, setCurrentView] = useState<ViewType>('hero');
  const [diagnosticResult, setDiagnosticResult] = useState<DiagnosticResult | null>(null);
  // Mientras llega el último diagnóstico NO se sabe si existe: sin esto el panel
  // mostraba "Sin diagnóstico aún" un instante antes del puntaje real.
  const [diagCargando, setDiagCargando] = useState(true);
  const [orgTab, setOrgTab] = useState<'perfil' | 'esg' | 'dataroom'>('perfil');

  // Enlace profundo: ?vista=dataroom|diagnostico|validador|academia (lo usa EYWA
  // Agro). Se guarda en sessionStorage para sobrevivir al login: si la persona no
  // tenía sesión en este dominio, llega a la sección pedida después de entrar.
  useEffect(() => {
    try {
      const v = new URLSearchParams(window.location.search).get('vista');
      if (v) {
        sessionStorage.setItem('eywa_vista', v);
        window.history.replaceState({}, '', window.location.pathname);
        if (!user) setShowLogin(true);
      }
    } catch { /* sin sessionStorage: se ignora el enlace */ }
  }, [user]);
  useEffect(() => {
    if (!user) return;
    let v: string | null = null;
    try { v = sessionStorage.getItem('eywa_vista'); sessionStorage.removeItem('eywa_vista'); } catch {}
    const destinos: Record<string, () => void> = {
      dataroom:    () => { setOrgTab('dataroom'); setCurrentView('organization'); },
      diagnostico: () => setCurrentView('diagnostic'),
      validador:   () => setCurrentView('validator'),
      academia:    () => setCurrentView('edutech'),
      // Entrada única a UNANCHA Agro: tras iniciar sesión, vuelve a pedir el código.
      agro:        () => { window.location.href = '/ir-a-agro'; },
    };
    if (v && destinos[v]) destinos[v]();
  }, [user]);

  // Al ENTRAR a "Diagnóstico" se decide una sola vez si mostrar el resumen de
  // "ya completado" (evita que la pantalla cambie a mitad del cuestionario si el
  // resultado llega tarde). "Nueva evaluación" lo apaga y abre el cuestionario.
  const [showDiagnosticSummary, setShowDiagnosticSummary] = useState(false);
  const diagnosticResultRef = useRef<DiagnosticResult | null>(null);
  useEffect(() => { diagnosticResultRef.current = diagnosticResult; }, [diagnosticResult]);
  // Se decide cuando ya se SABE si hay resultado (diagCargando=false): si no,
  // entrar por ?vista=diagnostico abría el cuestionario aunque ya estuviera hecho.
  useEffect(() => {
    if (currentView === 'diagnostic' && !diagCargando) setShowDiagnosticSummary(!!diagnosticResultRef.current);
  }, [currentView, diagCargando]);

  const diagnosticService = useMemo(
    () => new DiagnosticService(new DiagnosticRepository()),
    []
  );

  // Load latest diagnostic result (non-blocking)
  // Depende del ID, no del objeto `user`: la sesión se refresca varias veces al
  // entrar y cada refresco trae un objeto nuevo. Con `[user]` se pedía el
  // diagnóstico 4 veces seguidas y el puntaje tardaba ~5 s en aparecer.
  // Al cambiar de sección se vuelve arriba: antes se conservaba el scroll de la
  // sección anterior y, p. ej., Portafolio se abría a media página.
  useEffect(() => { window.scrollTo({ top: 0 }); }, [currentView]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) { setDiagCargando(false); return; }
    let cancelled = false;

    setDiagCargando(true);
    diagnosticService.getLatestResult(userId, getOrgActivaId())
      .then(result => { if (!cancelled) setDiagnosticResult(result); })
      .catch(() => { /* table may not exist */ })
      .finally(() => { if (!cancelled) setDiagCargando(false); });

    return () => { cancelled = true; };
  }, [userId, diagnosticService]);

  // Save diagnostic result via service
  const handleDiagnosticComplete = useCallback(async (result: DiagnosticResult) => {
    setDiagnosticResult(result);
    if (user) {
      // Se guarda contra la organización ACTIVA: el diagnóstico es de la empresa.
      await diagnosticService.saveResult(user.id, result, getOrgActivaId()).catch(() => {});
    }
  }, [user, diagnosticService]);

  // SEO: durante `loading` se renderiza la LANDING, no un spinner.
  // En el servidor la sesión siempre está resolviéndose, así que devolver
  // <LoadingScreen/> hacía que Google (y todo rastreador que no ejecuta JS)
  // recibiera una pantalla de carga vacía en la página más importante del sitio.
  // Coste asumido: un usuario ya logueado ve la landing unos ms al recargar.
  if (loading) return <HomePage onGetStarted={() => setShowLogin(true)} />;
  if (!user && showLogin) return <LoginPage onBack={() => setShowLogin(false)} />;
  if (!user) return <HomePage onGetStarted={() => setShowLogin(true)} />;

  const role = profile?.role || 'user';

  return (
    <div className="flex min-h-screen bg-white">
      <NavigationSidebar
        currentView={currentView}
        userRole={role}
        userName={profile?.fullName || 'Usuario'}
        userEmail={profile?.email || ''}
        userId={profile?.id ?? user?.id}
        userPlan={profile?.plan || 'free'}
        onNavigate={(view) => setCurrentView(view as ViewType)}
        onLogout={signOut}
      />

      <div key={currentView} className="ey-app ey-view flex-1 min-w-0 ml-0 md:ml-[var(--ey-sidebar,5rem)] pb-20 md:pb-0 transition-all duration-300">
        {currentView === 'hero' && <HeroDashboard diagnosticResult={diagnosticResult} cargandoDiagnostico={diagCargando} onStartDiagnostic={() => setCurrentView('diagnostic')} onOpenDataroom={() => { setOrgTab('dataroom'); setCurrentView('organization'); }} onOpenAcademia={() => setCurrentView('edutech')} />}
        {currentView === 'diagnostic' && (
          diagCargando ? (
            <div className="min-h-[60vh] flex items-center justify-center" aria-busy="true">
              <div className="w-8 h-8 rounded-full border-2 border-emerald-200 border-t-emerald-600 animate-spin" />
            </div>
          ) : diagnosticResult && showDiagnosticSummary ? (
            <DiagnosticCompleted
              result={diagnosticResult}
              onRetake={() => setShowDiagnosticSummary(false)}
              onNavigate={(view) => setCurrentView(view as ViewType)}
            />
          ) : (
            <DiagnosticInterface onScoreComplete={(result) => { handleDiagnosticComplete(result); setCurrentView('hero'); }} />
          )
        )}
        {currentView === 'validator' && <ValidadorProyectos />}
        {currentView === 'organization' && <OrganizationProfile key={orgTab} initialTab={orgTab} onNavigate={(view) => setCurrentView(view as ViewType)} />}
        {currentView === 'simbiocreacion' && <SimbiocreacionDashboard />}
        {currentView === 'portfolio' && <InvestorPortfolio />}
        {currentView === 'edutech' && <EdutechDashboard />}

        {currentView === 'superadmin' && role === 'superadmin' && <SuperAdminDashboard />}
        {currentView === 'admin' && hasMinimumRole(role, 'admin') && <AdminDashboard />}
        {currentView === 'gestor' && hasMinimumRole(role, 'gestor') && <GestorDashboard />}
        {currentView === 'seguimiento' && hasMinimumRole(role, 'admin') && <SeguimientoProyecto />}

        {currentView === 'notifications' && (
          <NotificationsPanel onNavigate={(view) => setCurrentView(view as ViewType)} />
        )}
        {currentView === 'settings' && <SettingsDashboard />}
      </div>
    </div>
  );
}
