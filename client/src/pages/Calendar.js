import React from 'react';
import LoadCalendar from '../components/LoadCalendar';
import useDocumentTitle from '../utils/useDocumentTitle';

export default function Calendar() {
  useDocumentTitle('Calendar');
  return (
    <div className="page-enter">
      <div style={{ marginBottom: 20 }}>
        <h1 className="section-title"><span className="accent">Calendar</span></h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 4 }}>Every load from pickup to delivery, by day, week or month, or as a timeline for each driver.</p>
      </div>
      <LoadCalendar />
    </div>
  );
}
