import React from 'react';
import EntityPage from '../components/EntityPage';
import EntityDetail from '../components/EntityDetail';
import { DRIVERS } from '../components/fleet/fleetConfig';

export default function Drivers() {
  return <EntityPage config={DRIVERS} />;
}

export function DriverDetail() {
  return <EntityDetail config={DRIVERS} />;
}
