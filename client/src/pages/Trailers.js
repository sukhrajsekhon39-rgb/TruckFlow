import React from 'react';
import EntityPage from '../components/EntityPage';
import EntityDetail from '../components/EntityDetail';
import { TRAILERS } from '../components/fleet/fleetConfig';

export default function Trailers() {
  return <EntityPage config={TRAILERS} />;
}

export function TrailerDetail() {
  return <EntityDetail config={TRAILERS} />;
}
