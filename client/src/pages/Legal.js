import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { LogoMark, Wordmark } from '../components/Brand';
import useDocumentTitle from '../utils/useDocumentTitle';
import './legal.css';

// Plain-language drafts. They should be reviewed by a lawyer before TruckFlow is offered publicly.
const UPDATED = 'November 29, 2026';

function LegalPage({ title, children }) {
  useDocumentTitle(title);
  return (
    <div className="legal">
      <header className="legal-top">
        <Link to="/" className="legal-brand" aria-label="TruckFlow home"><LogoMark size={28} /><Wordmark size={22} /></Link>
        <Link to="/" className="legal-back"><ArrowLeft size={15} /> Back</Link>
      </header>
      <main className="legal-body">
        <h1>{title}</h1>
        <p className="legal-updated">Last updated {UPDATED}</p>
        {children}
        <p className="legal-contact">Questions about this page? Contact us through the email on our website.</p>
      </main>
    </div>
  );
}

export function Terms() {
  return (
    <LegalPage title="Terms of Service">
      <p>These terms cover your use of TruckFlow, software for running a trucking company’s loads, drivers, equipment, documents and invoices. By creating an account or joining a team, you agree to them.</p>
      <h2>Your account</h2>
      <p>You need to give accurate details and keep your password private. The person who creates a company account is its owner and can invite and remove team members. You are responsible for what happens under your account and your team’s accounts.</p>
      <h2>Your data</h2>
      <p>The information you put into TruckFlow (loads, documents, drivers, brokers, invoices and company details) belongs to you. We store and process it only to run the service for you, as described in our <Link to="/privacy">Privacy Policy</Link>. Each company’s data is kept separate from every other company’s.</p>
      <h2>Acceptable use</h2>
      <p>Don’t use TruckFlow for anything unlawful, to send unwanted email, to upload harmful files, or to try to reach another company’s data or disrupt the service.</p>
      <h2>Invoices and payments you send</h2>
      <p>TruckFlow helps you create and send invoices, but you are responsible for their accuracy, for your agreements with brokers, shippers and factoring companies, and for any taxes. Mileage, detention and timing figures are estimates to help you; check them before you bill.</p>
      <h2>Availability and changes</h2>
      <p>We work to keep TruckFlow available and your data safe, but the service is provided “as is” and we can’t promise it will be uninterrupted or error-free. Keep your own copies of important documents. We may update the service and these terms; if a change is significant, we’ll tell you in the app or by email.</p>
      <h2>Ending your account</h2>
      <p>You can delete your company and all its data at any time in Settings. We may suspend accounts that break these terms.</p>
      <h2>Liability</h2>
      <p>To the extent the law allows, TruckFlow isn’t liable for indirect or consequential losses, such as lost profits or missed payments, arising from use of the service.</p>
    </LegalPage>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <p>This explains what TruckFlow collects, why, and the choices you have.</p>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your name, email and a securely hashed password (we can’t read your password).</li>
        <li><strong>Company data you enter:</strong> loads, routes, times, rates, documents you upload, drivers, equipment, brokers, factoring details and company information.</li>
        <li><strong>Basic technical data:</strong> sign-in times and the network address of requests, used for security (for example, blocking repeated failed sign-ins).</li>
      </ul>
      <h2>How we use it</h2>
      <p>Only to provide TruckFlow: showing your data to you and your team, creating invoices, sending the emails you ask for (invoices, invites, password resets), and keeping accounts secure. We don’t sell your data or use it for advertising.</p>
      <h2>Who else handles it</h2>
      <p>We use service providers to run TruckFlow: hosting, a database, email delivery, and address and mileage lookups (which receive the addresses you look up). They handle data only to provide those services to us.</p>
      <h2>Cookies</h2>
      <p>We use one essential cookie to keep you signed in. We don’t use tracking or advertising cookies.</p>
      <h2>Keeping it safe</h2>
      <p>Connections are encrypted, passwords are hashed, each company’s data is kept separate, and documents are only served to signed-in members of their company.</p>
      <h2>Your choices</h2>
      <p>You can view and change your data in the app, export your loads to a spreadsheet, and delete your company and all of its data at any time in Settings. Deleted data is removed from our live systems.</p>
    </LegalPage>
  );
}
