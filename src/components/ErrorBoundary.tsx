import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'Error inesperado en la aplicación.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary capturó un error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F3F6F9] dark:bg-[#101E2E] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] rounded-xl p-8">
            <div className="text-xs font-medium text-[#008053] dark:text-[#10B981] mb-2">NEXUS · Recuperación</div>
            <h1 className="text-xl font-bold text-[#0A2239] dark:text-[#F3F4F6] mb-2">
              Ocurrió un inconveniente al cargar el módulo
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 mb-4 leading-relaxed">
              Podés recargar el panel sin perder tus datos guardados localmente. Si estabas
              sincronizando con Firebase, verificá tu sesión de Google y los permisos del proyecto.
            </p>
            <pre className="text-xs font-mono bg-[#F3F6F9] dark:bg-[#101E2E] border border-neutral-200 dark:border-[#1F344D] rounded-lg p-3 overflow-auto max-h-36 text-neutral-700 dark:text-neutral-200 mb-6">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 bg-[#008053] hover:bg-[#006843] text-white text-sm font-medium rounded-lg transition-colors"
            >
              Recargar sistema
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
