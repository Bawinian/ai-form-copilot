import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

interface DemoPortalProps {
  formRef: React.RefObject<HTMLFormElement | null>;
  onManualSubmitted?: () => void;
}

export const DemoPortal: React.FC<DemoPortalProps> = ({ formRef, onManualSubmitted }) => {
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    onManualSubmitted?.();
    window.setTimeout(() => setSubmitted(false), 4000);
  };

  return (
    <div>
      <h2 className="portal-form-title">Future Innovators Fellowship</h2>
      <p className="portal-form-sub">2026 Scholarship Application • Due Nov 30</p>

      {submitted && (
        <div className="submit-banner">
          <CheckCircle2 size={18} />
          <span>Application submitted! You did it!</span>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="portal-form">
        <div className="field-group">
          <label htmlFor="applicant-first-name">First Name *</label>
          <input id="applicant-first-name" name="firstName" type="text" required placeholder="Your first name" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-last-name">Last Name *</label>
          <input id="applicant-last-name" name="lastName" type="text" required placeholder="Your last name" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-email">Email Address *</label>
          <input id="applicant-email" name="email" type="email" required placeholder="you@university.edu" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-phone">Phone Number</label>
          <input id="applicant-phone" name="phone" type="tel" placeholder="+1 (555) 000-0000" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-university">University / Institution *</label>
          <input id="applicant-university" name="university" type="text" required placeholder="Your school" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-major">Major / Field of Study *</label>
          <input id="applicant-major" name="major" type="text" required placeholder="e.g. Computer Science" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-gpa">Cumulative GPA</label>
          <input id="applicant-gpa" name="gpa" type="text" placeholder="e.g. 3.85" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-grad-year">Expected Graduation Year</label>
          <input id="applicant-grad-year" name="graduationYear" type="text" placeholder="e.g. 2027" />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-linkedin">LinkedIn Profile</label>
          <input id="applicant-linkedin" name="linkedin" type="url" placeholder="https://linkedin.com/in/..." />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-reference">Academic Reference Name</label>
          <input
            id="applicant-reference"
            name="academicReference"
            type="text"
            placeholder="Professor or advisor name"
          />
        </div>

        <div className="field-group">
          <label htmlFor="applicant-motivation">Why are you applying for this fellowship?</label>
          <textarea
            id="applicant-motivation"
            name="motivationEssay"
            rows={4}
            placeholder="Share 2–3 sentences about your goals..."
          />
        </div>

        <button type="submit" className="btn-manual-submit">
          Submit Application
        </button>
      </form>
    </div>
  );
};
