import React from 'react';
import EntityPage from '../components/EntityPage';
import EntityDetail from '../components/EntityDetail';
import { TRUCKS } from '../components/fleet/fleetConfig';

export default function Trucks() {
  return <EntityPage config={TRUCKS} />;
}

export function TruckDetail() {
  return <EntityDetail config={TRUCKS} />;
}
