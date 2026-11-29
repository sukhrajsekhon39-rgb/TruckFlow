import React from 'react';
import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import useDocumentTitle from '../utils/useDocumentTitle';

// A wrong address: say so, and offer the way back
export default function NotFound() {
  useDocumentTitle('Page not found');
  const { status } = useAuth();
  const inApp = status === 'in';
  return (
    <div className="nf">
      <Compass size={34} strokeWidth={1.5} />
      <h1 className="serif">Off the map.</h1>
      <p>This page doesn’t exist, or it was moved. Check the address, or head back.</p>
      <div className="nf-actions">
        <Link to={inApp ? '/dashboard' : '/'} className="btn btn-primary">{inApp ? 'Go to dashboard' : 'Go to the home page'}</Link>
        {inApp && <Link to="/loads" className="btn btn-secondary">Loads</Link>}
      </div>
    </div>
  );
}
