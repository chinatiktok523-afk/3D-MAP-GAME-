import { useEffect } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { World3DExporterModal } from './components/World3DExporterModal';

export default function App() {
  useEffect(() => {
    document.body.dataset.state = 'title';
  }, []);

  return (
    <ErrorBoundary>
      <World3DExporterModal standalone />
    </ErrorBoundary>
  );
}
