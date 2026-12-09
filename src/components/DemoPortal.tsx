import React, { useState } from 'react';
import { Briefcase, CheckCircle2, GraduationCap, Paperclip } from 'lucide-react';
import type { PracticeFormId } from '../types/copilot';

interface DemoPortalProps {
  formRef: React.RefObject<HTMLFormElement | null>;
  practiceKind?: PracticeFormId;
  onSwitchPracticeKind?: (next: PracticeFormId) => void;
  onManualSubmitted?: () => void;
}

export const DemoPortal: React.FC<DemoPortalProps> = ({
  formRef,
  practiceKind = 'scholarship',
  onSwitchPracticeKind,
  onManualSubmitted,
}) => {
  const [submitted, setSubmitted] = useState(false);
  const [firstGenChoice, setFirstGenChoice] = useState<'Yes' | 'No' | ''>('');
  const [transcriptName, setTranscriptName] = useState('');
  const [resumeName, setResumeName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    onManualSubmitted?.();
    window.setTimeout(() => setSubmitted(false), 4500);
  };

  return (
    <div className="practice-portal-root">
      {onSwitchPracticeKind && (
        <div className="practice-switcher-bar">
          <button
            type="button"
            className={`practice-switch-pill ${practiceKind === 'scholarship' ? 'active' : ''}`}
            onClick={() => onSwitchPracticeKind('scholarship')}
          >
            <GraduationCap size={14} />
            <span>Scholarship Demo</span>
          </button>
          <button
            type="button"
            className={`practice-switch-pill ${practiceKind === 'internship' ? 'active' : ''}`}
            onClick={() => onSwitchPracticeKind('internship')}
          >
            <Briefcase size={14} />
            <span>Internship Demo</span>
          </button>
        </div>
      )}

      {practiceKind === 'scholarship' ? (
        <>
          <div className="practice-header-badge">Practice Sandbox • Safe to test anything</div>
          <h2 className="portal-form-title">Meridian STEM &amp; Leadership Scholarship</h2>
          <p className="portal-form-sub">$5,000 Annual Award • Realistic Practice Form (Safe Demo)</p>

          {submitted && (
            <div className="submit-banner">
              <CheckCircle2 size={18} />
              <span>Practice application submitted! Great job — nothing was sent anywhere.</span>
            </div>
          )}

          <form ref={formRef} onSubmit={handleSubmit} className="portal-form">
            <div className="portal-section-heading">1. About You</div>

            <div className="field-group">
              <label htmlFor="sch-first-name">First Name *</label>
              <input id="sch-first-name" name="firstName" autoComplete="given-name" type="text" required placeholder="Your first name" />
            </div>

            <div className="field-group">
              <label htmlFor="sch-last-name">Last Name *</label>
              <input id="sch-last-name" name="lastName" autoComplete="family-name" type="text" required placeholder="Your last name" />
            </div>

            <div className="field-group">
              <label htmlFor="sch-email">Email Address *</label>
              <input id="sch-email" name="email" autoComplete="email" type="email" required placeholder="you@university.edu" />
            </div>

            <div className="field-group">
              <label htmlFor="sch-phone">Phone Number</label>
              <input id="sch-phone" name="phone" autoComplete="tel" type="tel" placeholder="+1 (555) 000-0000" />
            </div>

            <div className="portal-section-heading">2. Academics</div>

            <div className="field-group">
              <label htmlFor="sch-university">University / Institution *</label>
              <input id="sch-university" name="university" autoComplete="organization" type="text" required placeholder="Your college or high school" />
            </div>

            <div className="field-group">
              <label htmlFor="sch-major">Major / Field of Study *</label>
              <input id="sch-major" name="major" type="text" required placeholder="e.g. Computer Science" />
            </div>

            <div className="field-group">
              <label htmlFor="sch-gpa">Cumulative Unweighted GPA (4.0 scale)</label>
              <input id="sch-gpa" name="gpa" type="text" placeholder="e.g. 3.85" />
            </div>

            <div className="field-group">
              <label htmlFor="sch-grad-year">Expected Graduation Year</label>
              <select id="sch-grad-year" name="graduationYear" defaultValue="">
                <option value="">Choose graduation year…</option>
                <option value="2026">2026</option>
                <option value="2027">2027</option>
                <option value="2028">2028</option>
                <option value="2029">2029</option>
                <option value="2030">2030</option>
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="sch-reference">Academic Reference Name</label>
              <input
                id="sch-reference"
                name="academicReference"
                type="text"
                placeholder="Professor, teacher, or advisor"
              />
            </div>

            <div className="portal-section-heading">3. Eligibility &amp; Waivers</div>

            <fieldset className="portal-fieldset">
              <legend>FERPA Recommendation Waiver *</legend>
              <small className="field-hint">
                Select whether you waive your right under FERPA to inspect confidential letters of recommendation.
              </small>
              <div className="portal-radio-stack">
                <label className="portal-radio-row">
                  <input type="radio" name="ferpaWaiver" value="Yes, I waive my right to access" required />
                  <span>Yes, I waive my right to access</span>
                </label>
                <label className="portal-radio-row">
                  <input type="radio" name="ferpaWaiver" value="No, I do not waive my right" />
                  <span>No, I do not waive my right</span>
                </label>
              </div>
            </fieldset>

            <fieldset className="portal-fieldset">
              <legend>Are you a first-generation college student?</legend>
              <small className="field-hint">
                Selecting &ldquo;Yes&rdquo; reveals an optional bonus question below (watch FormBuddy detect it live!).
              </small>
              <div className="portal-radio-stack">
                <label className="portal-radio-row">
                  <input
                    type="radio"
                    name="firstGenStudent"
                    value="Yes"
                    checked={firstGenChoice === 'Yes'}
                    onChange={() => setFirstGenChoice('Yes')}
                  />
                  <span>Yes</span>
                </label>
                <label className="portal-radio-row">
                  <input
                    type="radio"
                    name="firstGenStudent"
                    value="No"
                    checked={firstGenChoice === 'No'}
                    onChange={() => setFirstGenChoice('No')}
                  />
                  <span>No</span>
                </label>
              </div>
            </fieldset>

            {firstGenChoice === 'Yes' && (
              <div className="field-group conditional-reveal">
                <label htmlFor="sch-firstgen-story">
                  First-Gen Reflection (max 150 words)
                </label>
                <small className="field-hint">
                  Optional bonus question unlocked because you selected Yes above.
                </small>
                <textarea
                  id="sch-firstgen-story"
                  name="firstGenReflection"
                  rows={3}
                  placeholder="Briefly share how being first-gen shaped your educational journey..."
                />
              </div>
            )}

            <div className="portal-section-heading">4. Document Upload &amp; Short Essay</div>

            <div className="field-group">
              <label htmlFor="sch-transcript">Unofficial Transcript (PDF)</label>
              <label htmlFor="sch-transcript" className="file-upload-box">
                <Paperclip size={16} />
                <span>
                  {transcriptName
                    ? `Attached: ${transcriptName}`
                    : 'Choose PDF file (optional in practice mode)'}
                </span>
                <input
                  id="sch-transcript"
                  name="unofficialTranscript"
                  type="file"
                  accept=".pdf,.png,.jpg"
                  className="sr-file-input"
                  onChange={(e) => setTranscriptName(e.target.files?.[0]?.name || '')}
                />
              </label>
            </div>

            <div className="field-group">
              <label htmlFor="sch-essay">
                Describe a leadership challenge or project you&apos;re proud of (100–250 words) *
              </label>
              <small className="field-hint">
                Share what happened, what action you took, and what you learned. (100–250 words)
              </small>
              <textarea
                id="sch-essay"
                name="leadershipEssay"
                rows={4}
                required
                placeholder="Write in your own voice, or jot 2–3 bullets in FormBuddy and tap Polish..."
              />
            </div>

            <button type="submit" className="btn-manual-submit">
              Submit Practice Application
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="practice-header-badge">Practice Sandbox • Safe to test anything</div>
          <h2 className="portal-form-title">BrightPath Summer Product &amp; Tech Internship</h2>
          <p className="portal-form-sub">Remote / Hybrid • Realistic Job Application Practice</p>

          {submitted && (
            <div className="submit-banner">
              <CheckCircle2 size={18} />
              <span>Practice internship submitted! Great job — nothing was sent anywhere.</span>
            </div>
          )}

          <form ref={formRef} onSubmit={handleSubmit} className="portal-form">
            <div className="portal-section-heading">1. Contact &amp; Links</div>

            <div className="field-group">
              <label htmlFor="int-first-name">First Name *</label>
              <input id="int-first-name" name="firstName" autoComplete="given-name" type="text" required placeholder="Your first name" />
            </div>

            <div className="field-group">
              <label htmlFor="int-last-name">Last Name *</label>
              <input id="int-last-name" name="lastName" autoComplete="family-name" type="text" required placeholder="Your last name" />
            </div>

            <div className="field-group">
              <label htmlFor="int-email">Email Address *</label>
              <input id="int-email" name="email" autoComplete="email" type="email" required placeholder="you@university.edu" />
            </div>

            <div className="field-group">
              <label htmlFor="int-university">University / School *</label>
              <input id="int-university" name="university" autoComplete="organization" type="text" required placeholder="Your school" />
            </div>

            <div className="field-group">
              <label htmlFor="int-major">Major / Concentration *</label>
              <input id="int-major" name="major" type="text" required placeholder="e.g. Computer Science" />
            </div>

            <div className="field-group">
              <label htmlFor="int-portfolio">GitHub or Portfolio Link</label>
              <input id="int-portfolio" name="portfolio" type="url" placeholder="https://github.com/..." />
            </div>

            <div className="field-group">
              <label htmlFor="int-linkedin">LinkedIn Profile</label>
              <input id="int-linkedin" name="linkedin" type="url" placeholder="https://linkedin.com/in/..." />
            </div>

            <div className="portal-section-heading">2. Eligibility &amp; Resume</div>

            <fieldset className="portal-fieldset">
              <legend>Work Authorization &amp; Visa Sponsorship *</legend>
              <small className="field-hint">
                Will you now or in the future require employment visa sponsorship?
              </small>
              <div className="portal-radio-stack">
                <label className="portal-radio-row">
                  <input type="radio" name="visaSponsorship" value="No, I will not require sponsorship" required />
                  <span>No, I will not require sponsorship</span>
                </label>
                <label className="portal-radio-row">
                  <input type="radio" name="visaSponsorship" value="Yes, I will require sponsorship now or in the future" />
                  <span>Yes, I will require sponsorship now or in the future</span>
                </label>
              </div>
            </fieldset>

            <div className="field-group">
              <label htmlFor="int-resume">Resume / CV (PDF)</label>
              <label htmlFor="int-resume" className="file-upload-box">
                <Paperclip size={16} />
                <span>
                  {resumeName ? `Attached: ${resumeName}` : 'Choose Resume PDF (optional in practice mode)'}
                </span>
                <input
                  id="int-resume"
                  name="resumeFile"
                  type="file"
                  accept=".pdf,.doc,.docx"
                  className="sr-file-input"
                  onChange={(e) => setResumeName(e.target.files?.[0]?.name || '')}
                />
              </label>
            </div>

            <div className="field-group">
              <label htmlFor="int-why">Why BrightPath &amp; what problem excites you most? (50–150 words) *</label>
              <small className="field-hint">Keep it genuine and specific (50–150 words).</small>
              <textarea
                id="int-why"
                name="whyBrightPath"
                rows={4}
                required
                placeholder="Tell us what caught your eye about this team..."
              />
            </div>

            <button type="submit" className="btn-manual-submit">
              Submit Practice Application
            </button>
          </form>
        </>
      )}
    </div>
  );
};
