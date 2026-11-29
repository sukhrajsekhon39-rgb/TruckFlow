import React from 'react';
import EntityPage from '../components/EntityPage';
import EntityDetail from '../components/EntityDetail';
import { BROKERS } from '../components/fleet/fleetConfig';

export default function Brokers() {
  return <EntityPage config={BROKERS} />;
}

export function BrokerDetail() {
  return <EntityDetail config={BROKERS} />;
}
