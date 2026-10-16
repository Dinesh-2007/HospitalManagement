# Hospital Management System (HSMS)

A production-grade, multi-tenant Hospital Management System built on Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, and PostgreSQL. 

HSMS is engineered to consolidate every facet of modern healthcare administration and clinical operations into a unified, secure, and performant web platform. Designed to run as a multi-hospital or multi-branch ecosystem (`/[Hname]/...`), HSMS enables independent healthcare institutions to govern patient care, medical consultations, surgical facilities, pharmacy dispensing, inventory logistics, financial accounting, and administrative catalogs while maintaining strict tenant isolation and robust data governance.

---

## 📑 Table of Contents

1. [Executive Summary & System Vision](#executive-summary--system-vision)
2. [Multi-Tenant System Architecture & Security](#multi-tenant-system-architecture--security)
   - [2.1 URL-Driven Dynamic Tenant Routing](#21-url-driven-dynamic-tenant-routing)
   - [2.2 Session Isolation & Cookie Partitioning](#22-session-isolation--cookie-partitioning)
   - [2.3 Edge Middleware & Authentication Guards](#23-edge-middleware--authentication-guards)
3. [Patient Portal & Longitudinal Care Lifecycle](#patient-portal--longitudinal-care-lifecycle)
   - [3.1 Digital Patient Registration & Master Records](#31-digital-patient-registration--master-records)
   - [3.2 Demographic, Address & Contact Hierarchy](#32-demographic-address--contact-hierarchy)
   - [3.3 Family Dependent & Relationship Management](#33-family-dependent--relationship-management)
   - [3.4 Patient Self-Service Portal & History Hub](#34-patient-self-service-portal--history-hub)
4. [Appointment Scheduling Engine & Calendar Matrix](#appointment-scheduling-engine--calendar-matrix)
   - [4.1 Department & Physician Credentialing Exploration](#41-department--physician-credentialing-exploration)
   - [4.2 The Interactive Weekly Time-Slot Grid](#42-the-interactive-weekly-time-slot-grid)
   - [4.3 Dynamic Slot Allocation & Concurrency Protection](#43-dynamic-slot-allocation--concurrency-protection)
   - [4.4 Rescheduling Workflows & Audited Cancellations](#44-rescheduling-workflows--audited-cancellations)
5. [Clinical Check-in & Nursing Triage Vitals](#clinical-check-in--nursing-triage-vitals)
   - [5.1 Receptionist Check-In & Queue Token Generation](#51-receptionist-check-in--queue-token-generation)
   - [5.2 Accelerated Three-Stage Walk-In Flow](#52-accelerated-three-stage-walk-in-flow)
   - [5.3 Triage Physiological Biomarkers & Vitals Logging](#53-triage-physiological-biomarkers--vitals-logging)
6. [Doctor Consultation Suite & Electronic Prescribing](#doctor-consultation-suite--electronic-prescribing)
   - [6.1 Clinical Triage & Real-Time Patient Queues](#61-clinical-triage--real-time-patient-queues)
   - [6.2 The Unified Doctor Consultation Workspace](#62-the-unified-doctor-consultation-workspace)
   - [6.3 Interactive Prescription Builder](#63-interactive-prescription-builder)
   - [6.4 Electronic Prescription Transmission](#64-electronic-prescription-transmission)
7. [Hospital Queue Management Systems](#hospital-queue-management-systems)
   - [7.1 Out-Patient Department (OPD) Flow Monitor](#71-out-patient-department-opd-flow-monitor)
   - [7.2 In-Patient Department (IPD) Bed & Care Monitor](#72-in-patient-department-ipd-bed--care-monitor)
   - [7.3 Outpatient Pharmacy Dispensing Queue](#73-outpatient-pharmacy-dispensing-queue)
8. [Comprehensive Hospital Medical Records (MRD)](#comprehensive-hospital-medical-records-mrd)
   - [8.1 Patient-Centric vs. Visit-Centric Record Browsing](#81-patient-centric-vs-visit-centric-record-browsing)
   - [8.2 Five-Tab Longitudinal Encounter Dossier](#82-five-tab-longitudinal-encounter-dossier)
   - [8.3 Medical Record Auditing & Clinical Compliance](#83-medical-record-auditing--clinical-compliance)
9. [Pharmacy Operations, Dispensing & Supply Chain](#pharmacy-operations-dispensing--supply-chain)
   - [9.1 Consultation-Linked Prescription Dispensing](#91-consultation-linked-prescription-dispensing)
   - [9.2 Over-The-Counter (OTC) Retail Dispensing](#92-over-the-counter-otc-retail-dispensing)
   - [9.3 Warehouse Logistics, GRN & Batch Control](#93-warehouse-logistics-grn--batch-control)
   - [9.4 Inventory Reorder Thresholds & UOM Conversions](#94-inventory-reorder-thresholds--uom-conversions)
10. [Pricing Engine & Promotional Discount Schemes](#pricing-engine--promotional-discount-schemes)
    - [10.1 Multi-Tier Item & Service Pricing Engine](#101-multi-tier-item--service-pricing-engine)
    - [10.2 Tax Configurations, Landed Cost & Selling Margins](#102-tax-configurations-landed-cost--selling-margins)
    - [10.3 Dynamic Discount Rules & Promotional Coupons](#103-dynamic-discount-rules--promotional-coupons)
11. [Billing, Revenue Cycle & Claims Adjudication](#billing-revenue-cycle--claims-adjudication)
    - [11.1 Cash Point-of-Sale (POS) Settlement](#111-cash-point-of-sale-pos-settlement)
    - [11.2 Institutional & TPA Insurance Billing](#112-institutional--tpa-insurance-billing)
    - [11.3 Third-Party Payer Claims Tracking & Reconciliation](#113-third-party-payer-claims-tracking--reconciliation)
12. [The Metadata-Driven "Masters" Configuration Framework](#the-metadata-driven-masters-configuration-framework)
    - [12.1 The Dynamic Schema Engine Architecture](#121-the-dynamic-schema-engine-architecture)
    - [12.2 Clinical Master Catalogs](#122-clinical-master-catalogs)
    - [12.3 Consultant & Doctor Management Masters](#123-consultant--doctor-management-masters)
    - [12.4 Lab & Hospital Facility Infrastructure Masters](#124-lab--hospital-facility-infrastructure-masters)
    - [12.5 Pharmacy, Supply Chain & Logistics Masters](#125-pharmacy-supply-chain--logistics-masters)
    - [12.6 Accounts, General Ledger & Finance Masters](#126-accounts-general-ledger--finance-masters)
    - [12.7 Administrative & General Institutional Masters](#127-administrative--general-institutional-masters)
13. [User Administration & Role-Based Access Control (RBAC)](#user-administration--role-based-access-control-rbac)
    - [13.1 Institutional Personas & Role Boundaries](#131-institutional-personas--role-boundaries)
    - [13.2 Account Provisioning & Security Governance](#132-account-provisioning--security-governance)
14. [Design System & Frontend Architecture](#design-system--frontend-architecture)
    - [14.1 Dashboard Shell & Responsive Layout Engine](#141-dashboard-shell--responsive-layout-engine)
    - [14.2 Theme & Navigation State Synchronization](#142-theme--navigation-state-synchronization)
    - [14.3 Accessible Vector System & Custom UI Primitives](#143-accessible-vector-system--custom-ui-primitives)
15. [Data Architecture, Connection Pooling & Server Actions](#data-architecture-connection-pooling--server-actions)
    - [15.1 PostgreSQL Connection Pooling & Transaction Management](#151-postgresql-connection-pooling--transaction-management)
    - [15.2 Server Action Mutators vs. REST Route Handlers](#152-server-action-mutators-vs-rest-route-handlers)
    - [15.3 Field Normalization & Automated Schema Mapping](#153-field-normalization--automated-schema-mapping)

---

## 🏥 Executive Summary & System Vision

Modern healthcare enterprises operate across numerous interdependent divisions: frontline outpatient triage, specialist physician clinics, diagnostic imaging and laboratories, operative surgical theaters, inpatient nursing wards, compounding pharmacies, central supply warehouses, and corporate insurance billing offices. Historically, hospitals have relied on fragmented, siloed software packages requiring continuous manual re-entry, leading to clinical communication errors, billing leakage, and operational bottlenecks.

The **Hospital Management System (HSMS)** eliminates operational fragmentation by offering an all-in-one, enterprise-grade clinical and administrative platform. Engineered from the ground up to support modern healthcare logistics, HSMS delivers:
- **Instantaneous Inter-Departmental Synchronization**: When a physician finalizes a consultation, the electronic prescription instantly populates the pharmacy dispensing monitor, billable procedures immediately transfer to the cashier terminal, and follow-up consultation dates reflect on the patient's personal dashboard.
- **Enterprise Multi-Tenancy**: Multiple healthcare centers, satellite clinics, or regional hospital networks can operate concurrently on a single deployment without risking data cross-contamination.
- **Total Administrative Autonomy**: Hospital administrators can modify room rates, add consultation departments, update pharmacy formularies, configure laboratory equipment tariffs, and revise ledger charts through an intuitive, metadata-driven masters interface without writing code or redeploying servers.
- **Modern, Accessible Healthcare UX**: Built with responsive layouts, accessible dark and light themes, high-contrast indicators, and keyboard-friendly data entry grids tailored for high-volume triage environments.

---

## 🛡️ Multi-Tenant System Architecture & Security

HSMS is architected around multi-tenancy principles that guarantee complete logical separation between participating healthcare institutions while sharing an optimized, scalable serverless codebase.

### 2.1 URL-Driven Dynamic Tenant Routing
- Every hospital tenant is hosted under an isolated URL path segment formatted as `app/[Hname]/...` (for example, `/MemorialHospital/`, `/StJudeClinic/`, `/ApolloHealthcare/`).
- Root-level endpoints (`/`) serve as discovery and tenant onboarding portals, allowing new health organizations to self-provision through `/create-account`.
- Sub-routes within the dynamic directory automatically inherit the current tenant parameter context across every client component, server action, and background API handler.

### 2.2 Session Isolation & Cookie Partitioning
- Cross-tenant data leaks are prevented through strictly partitioned cookie namespaces.
- Instead of using a global authentication token, the application computes an isolated cookie key based on the sanitized tenant slug:
  $$\text{Cookie Name} = \text{"auth\_"} + \text{Hname}.\text{replace}(/[\wedge a\text{-}zA\text{-}Z0\text{-}9]/g, \text{"\_"})$$
- A user authenticated in one hospital branch cannot inspect, navigate, or alter data within another branch unless explicitly provisioned with separate credentials in that tenant's database partition.

### 2.3 Edge Middleware & Authentication Guards
The edge middleware (`middleware.ts`) governs all incoming HTTP requests before they reach Next.js route handlers:
- **Asset Filtering**: Automatically skips Next.js build internals (`/_next/`), image optimizers, static asset extensions (`.css`, `.js`, `.png`, `.svg`), and top-level public directories.
- **Public Patient Bypass**: To maximize patient accessibility, public booking and patient dashboard paths are granted explicit unauthenticated bypass:
  - `/[Hname]/book-appointment`
  - `/[Hname]/book-appointment/calendar`
  - `/[Hname]/patient-login`
  - `/[Hname]/patient-dashboard`
  - `/[Hname]/patient-book-appointment`
- **Internal Protection Barrier**: Any attempt to reach protected internal operational interfaces—such as `/[Hname]/doctor-consultation/`, `/[Hname]/checkin/`, `/[Hname]/masters/`, or `/[Hname]/pharmacy-dispensing/`—validates the presence of the tenant-scoped authentication cookie.
- **Automated Redirect Mechanism**: Missing or expired session tokens instantly redirect the client to that specific hospital branch's official sign-in screen (`/[Hname]`).
- **Cryptographic Security**: Passwords and sensitive authentication tokens are hashed using `bcrypt` with salt rounds adhering to modern cryptographic standards.

---

## 👤 Patient Portal & Longitudinal Care Lifecycle

The patient journey within HSMS begins with streamlined digital registration and continues across outpatient visits, inpatient stays, and post-consultation home care.

### 3.1 Digital Patient Registration & Master Records
The patient registry (`patient_registration`) acts as the single source of truth for individual identity across the hospital:
- **Authoritative Identifiers**: Upon first registration, the system assigns a sequential patient identifier (`PID-XXXX`) and correlates it with physical hospital file numbers (`hnNumber`).
- **Demographic Baselines**: Captures legal full name, calculated age, date of birth, biological sex, marital status, blood group, and profession.
- **National & Mediclaim Metadata**: Gathers national identity card numbers and records whether the patient possesses active mediclaim coverage (`mediclaimPolicyAvailable`), along with insurer policy identifiers and terms.

### 3.2 Demographic, Address & Contact Hierarchy
- **Three-Tier Cascading Geography**: Powered by the `country-state-city` engine, selecting a country dynamically filters states/provinces, which subsequently restricts the city selection list.
- **Multi-Line Contact Information**: Enforces phone number format validation (strict 10-digit formats) for primary mobile lines, office direct dial lines, residential telephone numbers, and email addresses.
- **Emergency Escalation Contacts**: Records next-of-kin names, relationships, and secondary contact details for emergency notifications.

### 3.3 Family Dependent & Relationship Management
- **Primary-Dependent Linking**: A primary registered patient can link family members to their account (`linkedPatientId`).
- **Supported Relationships**: Formally categorizes dependents as Spouse, Child, Parent, or Sibling.
- **Proxy Care & Booking**: Patients can schedule consultations, review electronic prescriptions, and track lab investigation results on behalf of their elderly parents or dependent children without requiring separate login credentials for each family member.

### 3.4 Patient Self-Service Portal & History Hub
- **Upcoming Consultation Hub**: Clear, chronological view of all scheduled visits, doctor names, specialty departments, and assigned appointment display IDs (`APT-YYYYMMDD-XXXX`).
- **Encounter Archive**: Allows patients to view and download historical consultation summaries, doctor advice, and clinical prescriptions.
- **Dynamic Vitals Overview**: Visualizes historical vital sign trends captured by nursing triage across prior hospital check-ins.

---

## 📅 Appointment Scheduling Engine & Calendar Matrix

The appointment scheduling engine eliminates double-bookings, balances doctor workloads, and provides patients and receptionists with real-time visibility into physician availability.

### 4.1 Department & Physician Credentialing Exploration
- **Specialty Department Discovery**: Patients filter by clinical and surgical disciplines (e.g., Cardiology, Neurology, Orthopedics, Pediatrics, Dermatology).
- **Physician Selection & Bio Cards**: Detailed modal cards display doctor profile photographs, primary qualifications (MBBS, MD, MS, FRCS), specialized fellowships, hospital room numbers, and clinical shift hours.
- **Registration & Licensing Visibility**: Displays official medical council registration numbers to inspire clinical trust.

### 4.2 The Interactive Weekly Time-Slot Grid
Located at `/[Hname]/book-appointment/calendar/`, the calendar grid dynamically translates doctor availability rules into interactive booking blocks:
- **Date Range Verification**: Evaluates whether the selected date falls between the doctor's active scheduling boundaries (`appointment_from_date` to `appointment_to_date`).
- **Day-of-Week Mapping**: Matches target calendar dates against recurring availability arrays (e.g., `["Monday", "Wednesday", "Friday"]`).
- **Slot Granularity Division**: Computes the daily time block between `available_time_from` and `available_time_to`, fragmenting the working day into uniform consultation intervals based on `time_slot_minutes` (configured per doctor, typically 10, 15, 20, or 30 minutes).

### 4.3 Dynamic Slot Allocation & Concurrency Protection
- **Multi-State Visual Matrix**:
  - *Open Slot*: Green/neutral clickable block indicating immediate availability.
  - *Booked Slot*: Greyed-out, disabled block representing an existing appointment.
  - *Patient Reserved Slot*: Distinctly highlighted block displaying the patient’s active reservation.
  - *Expired Slot*: Automatically disabled time blocks for past hours of the current day.
- **Atomic Concurrency Protection**: Validates slot availability on database commit, rejecting concurrent duplicate bookings and notifying the user if a slot was reserved moments prior.
- **Display ID Generation**: Every confirmed appointment receives a formatted reference:
  $$\text{Display ID} = \text{"APT-"} + \text{YYYYMMDD} + \text{"-"} + \text{DailySequence}$$

### 4.4 Rescheduling Workflows & Audited Cancellations
- **Non-Destructive Rescheduling**: Patients or staff can initiate reschedule mode, automatically maintaining original patient references and clinical notes while shifting the calendar reservation to a new date and time.
- **Cancellation Audits**: Enforces capture of cancellation reasons, user identities, and role attribution (`cancelledByRole: "Patient" | "Doctor" | "Receptionist"`), maintaining an immutable historical audit trail.

---

## 🩺 Clinical Check-in & Nursing Triage Vitals

The check-in module bridges the reception front-desk with clinical consultation rooms, tracking patient flow through physical hospital facilities.

### 5.1 Receptionist Check-In & Queue Token Generation
Located at `/[Hname]/checkin/`:
- **Daily Arrival Dashboard**: Front-desk operators monitor all scheduled patients for the current calendar date, with live search across names, phone numbers, and departments.
- **Arrival Timestamping**: Clicking "Check In" stamps the record with `check_in_time = NOW()`, transitioning the appointment status from `Scheduled` to `Checked In`.
- **Daily Queue ID Issuance**: Allocates a daily running token and institutional queue reference (`QUE-YYYYMMDD-XXXX`), which appears on physical lobby displays and consultation queue monitors.

### 5.2 Accelerated Three-Stage Walk-In Flow
To accommodate urgent outpatient visits without pre-booked appointments, the check-in suite features an optimized three-step modal:
1. **Phone Number Lookup**: Validates mobile numbers against the patient master database via `/api/[Hname]/patient-auth`. If a match exists, existing patient details are populated instantly.
2. **Rapid Registration**: For first-time visitors, presents an expedited intake form capturing name, date of birth, gender, residential address, and emergency contact.
3. **Duty Doctor Assignment**: Staff pick an active department and on-duty physician, immediately generating a walk-in appointment record and routing the patient into triage.

### 5.3 Triage Physiological Biomarkers & Vitals Logging
Nursing staff record baseline physiological measurements at the triage station (`/[Hname]/patient-vitals/`):
- **Cardiovascular Vitals**: Systolic Blood Pressure (mmHg), Diastolic Blood Pressure (mmHg), and Pulse Rate (bpm).
- **Respiratory & Saturation**: Respiratory Rate (breaths per minute) and Blood Oxygen Saturation ($SpO_2$ percentage).
- **Physical Measurements & BMI**: Height (cm) and Weight (kg), with automated client-side Body Mass Index calculation:
  $$\text{BMI} = \frac{\text{Weight (kg)}}{(\text{Height (m)})^2}$$
- **Metabolic Indicators**: Body Temperature (°F or °C) and Blood Sugar Levels ($mg/dL$, tagged as Fasting, Post-Prandial, or Random).
- **Clinical Triage Flags**: Freeform text area for nursing remarks, identifying patients presenting with acute distress or critical vitals.

---

## 👨‍⚕️ Doctor Consultation Suite & Electronic Prescribing

The physician workstation (`/[Hname]/doctor-consultation/`) provides doctors with a consolidated clinical dashboard that combines history inspection, diagnostic documentation, and electronic prescribing.

### 6.1 Clinical Triage & Real-Time Patient Queues
The doctor interface categorizes daily appointments into three functional queue views:
- **Upcoming Queue**: Arrived and checked-in patients whose vitals have been logged by triage nursing staff, sorted by queue token sequence.
- **Draft Queue**: In-progress clinical encounters where the physician has begun charting or entering prescriptions but has not yet concluded the visit.
- **Completed Queue**: Finalized patient consultations, providing historical reference and re-print capabilities for prescriptions.

### 6.2 The Unified Doctor Consultation Workspace
Selecting a patient opens a comprehensive four-tab clinical panel:
- **Patient Details Tab**: Displays full demographics, calculated age, contact telephone numbers, home address, and linked family members.
- **Vitals Tab**: Real-time display of baseline vital signs captured during check-in, highlighting values outside safe clinical thresholds.
- **Consultation Form Tab**:
  - *Chief Complaints & Symptoms*: Tagging symptoms from the standardized Symptoms Master catalog.
  - *Diagnostic Formulation*: Primary and secondary disease diagnoses linked to ICD disease masters.
  - *Follow-Up Interval*: Configurable return duration in days (`followUpDays`), automatically calculating the recommended `nextVisitDate`.
  - *Clinical Advice*: General non-pharmacological instructions, dietary guidelines, and physical activity restrictions.
- **History Tab**: Longitudinal chronological log of all historical consultations across cardiology, orthopedics, general medicine, and surgery, detailing past diagnoses, vital trends, and previous prescriptions.

### 6.3 Interactive Prescription Builder (`prescription-table.tsx`)
The electronic prescription suite enables rapid and accurate medication ordering:
- **Formulary Lookup**: Search input dynamically auto-completes drug names against the active Pharmacy Item Master (`item_master_medicine`), displaying brand names, generic formulations, and strengths.
- **Standardized Dosing Frequencies**: Rapid selection across standard clinical intervals:
  - *Morning / Mid-day / Evening / Bedtime*
  - *Every 8 Hours / Every 12 Hours*
  - *Once Daily / Twice Daily / Thrice Daily*
  - *As Needed (PRN / Need Basis)*
- **Administration Instructions**: Standardized instruction tags (e.g., *Before Food*, *After Meals*, *With Warm Water*, *Apply Topically*).
- **Duration & Unit Calculation**: Specifying dosage frequency and course length in days automatically calculates the required dispensing quantity (e.g., 2 tablets daily $\times$ 7 days $=$ 14 tablets).

### 6.4 Electronic Prescription Transmission
Upon physician completion:
- The prescription data is structured into a normalized JSON payload.
- Saving the encounter updates the consultation entry and flags `sended = "Yes"`.
- This status transition instantly triggers the appearance of the drug order in the Outpatient Pharmacy Dispensing Queue, eliminating paper slip handoffs and transcription delays.

---

## 🚦 Hospital Queue Management Systems

Hospital departments rely on synchronized queue displays to manage physical patient flow and avoid lobby congestion.

### 7.1 Out-Patient Department (OPD) Flow Monitor
Located at `queue-management/out-patient/`:
- **Live Status Badges**: Displays token numbers, patient legal names, assigned consulting physician, clinical department, and room locations.
- **State Progression**:
  - `Waiting`: Patient checked in and awaiting physician call.
  - `In Consultation`: Patient actively inside the consultation chamber.
  - `Completed`: Consultation concluded; patient directed to pharmacy or cashier.
- **Public Display Mode**: Clean, high-contrast display view suitable for deployment on wall-mounted corridor and waiting lobby screens.

### 7.2 In-Patient Department (IPD) Bed & Care Monitor
Located at `queue-management/in-patient/`:
- **Inpatient Census**: Displays active admissions across intensive care units, private wards, and recovery rooms.
- **Attending Staff**: Tracks assigned primary physicians and attending floor nurses.
- **Discharge Clearance Workflow**: Highlights inpatients cleared for discharge, pending final bill settlement and pharmacy medication reconciliation.

### 7.3 Outpatient Pharmacy Dispensing Queue
Located at `queue-management/pharmacist-screen/`:
- **Real-Time Prescription Arrival**: Tracks incoming electronic prescriptions from doctor consultation rooms.
- **Compounding & Packaging Tracking**: Displays prescription preparation progress (Order Received, Dispensing In Progress, Packaged & Ready for Collection).
- **Patient Notification Callouts**: Issues audio-visual tokens calling patients to specific pharmacy counter windows.

---

## 📂 Comprehensive Hospital Medical Records (MRD)

The Medical Records Department (MRD) module (`/[Hname]/records/`) serves as the institutional repository for clinical governance, patient history audits, and legal compliance.

### 8.1 Patient-Centric vs. Visit-Centric Record Browsing
- **Patient-Centric Mode**: Aggregates records by unique individual identity (`patientId`), summarizing total lifetime visits, primary attending specialists, and first/last admission dates.
- **Visit-Centric Mode**: Chronological transaction stream of every hospital encounter, outpatient visit, diagnostic test, and inpatient admission across all facilities.
- **Search & Filtering Engine**: Instant filtering across patient names, hospital numbers (`hnNumber`), phone numbers, attending physicians, and date ranges.

### 8.2 Five-Tab Longitudinal Encounter Dossier
Clicking into any clinical record opens an exhaustive encounter overview:
1. **Patient Profile Panel**: Personal identity, demographic history, emergency contacts, and linked insurance coverage.
2. **Clinical Vitals Audit**: Exact vital measurements logged during that specific visit's triage intake.
3. **Physician Consultation Record**: Attending doctor, specialty department, recorded symptoms, final diagnosis, clinical remarks, and follow-up directives.
4. **Prescription & Pharmacy Dispensation**: Detailed list of prescribed medications cross-referenced with exact pharmacy dispensing logs, batch numbers, dispensed quantities, and total billing amounts.
5. **Lifetime Visit History**: Complete historical timeline of prior outpatient consultations, hospital admissions, and surgical procedures.

### 8.3 Medical Record Auditing & Clinical Compliance
- **Role-Based Access Governance**: Medical records access is strictly restricted to authorized medical records officers, clinical audit committees, and hospital administrators via `getCurrentUserRole()`.
- **Immutable Log Trails**: Tracks which administrative accounts view or export patient medical histories, upholding data privacy regulations.

---

## 💊 Pharmacy Operations, Dispensing & Supply Chain

The pharmaceutical subsystem manages medication dispensing, stock valuation, supplier procurement, and warehouse inventory control.

### 9.1 Consultation-Linked Prescription Dispensing
Located at `/[Hname]/pharmacy-dispensing/`:
- **Live Consultation Pull**: Directly reads records from `doctor_consultation_entry` where `sended = "Yes"`.
- **Prescription Line Item Parsing**: Automatically unpacks prescribed medication rows, displaying medicine name, dosage, frequency, course duration, and prescribed quantity.
- **Automated Price Computation**: Connects with active hospital pricing schedules (`/api/[Hname]/forms/pricing`), multiplying unit selling prices by dispensed quantities to calculate accurate sub-totals and billing amounts.
- **Inventory Deduction**: Dispensing medications automatically deducts quantities from the active warehouse stock balance.

### 9.2 Over-The-Counter (OTC) Retail Dispensing
For direct retail pharmacy patrons without a formal outpatient doctor visit:
- **Expedited Customer Lookup**: Cashiers query customer mobile numbers via `/api/[Hname]/dispense?phone=...`.
- **Ad-Hoc Patient Registration**: Instantly captures customer name and phone details if no prior hospital record exists.
- **Manual Formulary Selection**: Allows pharmacists to select medications, enter custom quantities, apply standard retail pricing, and issue immediate receipts tagged as "Pharmacy Only".

### 9.3 Warehouse Logistics, GRN & Batch Control
- **Goods Receipt Notes (GRN)**: Formal dock receiving module to verify incoming manufacturer shipments against purchase orders, logging received quantities, batch numbers, manufacturing dates, and expiration dates.
- **Multi-Location Warehousing**: Tracks inventory balances across distinct physical locations:
  - *Central Drug Store*: Bulk storage receiving direct vendor deliveries.
  - *Floor Sub-Pharmacies*: Decentralized storage points for outpatient and inpatient wings.
  - *Emergency & OT Carts*: Dedicated stock for surgical suites and trauma bays.
  - *Transit Storage*: Manages inter-facility stock transfers.

### 9.4 Inventory Reorder Thresholds & UOM Conversions
- **Automated Stock Boundaries**: Maintains `minimumStockQty` and `maximumStockQty` thresholds per item, triggering low-stock replenishment flags before shortages occur.
- **Dual Unit of Measurement (UOM) Logic**: Supports complex unit conversions, allowing purchasing teams to buy in bulk units (e.g., cartons, boxes, vials, kilograms) while the dispensary sells in fractional consumer units (strips, tablets, milliliters, milligrams) via a defined `conversionFactor`.

---

## 🏷️ Pricing Engine & Promotional Discount Schemes

Hospital pricing structures must accommodate varying commercial arrangements, regulatory caps, insurance tariffs, and seasonal health campaign discounts.

### 10.1 Multi-Tier Item & Service Pricing Engine
Located at `/[Hname]/pricing/`:
- **Integrated Formulary Selection**: Pricing officers choose medications, consumable supplies, or clinical procedures from the master catalogs.
- **Effective Date Scheduling**: Defines exact `effectiveDate` and `expiresAt` windows for tariffs, enabling scheduled rate adjustments without disrupting active operations.

### 10.2 Tax Configurations, Landed Cost & Selling Margins
HSMS implements a mathematical pricing matrix that balances margins and taxes:
- **Base Cost**: Direct acquisition or production cost of the pharmaceutical item or service.
- **Margin Configuration**: Supports both percentage markups (e.g., $25\%$ profit margin) and fixed monetary additions.
- **Mathematical Computation Flow**:
  $$\text{Margin Amount} = \text{Base Cost} \times \left(\frac{\text{Margin Value}}{100}\right) \quad (\text{if percentage})$$
  $$\text{Unit Price} = \text{Base Cost} + \text{Margin Amount}$$
  $$\text{Tax Amount} = \text{Unit Price} \times \left(\frac{\text{Tax Percent}}{100}\right)$$
  $$\text{Selling Price} = \text{Unit Price} + \text{Tax Amount}$$
- **Persistence**: Persists calculated unit prices, tax components, landed prices, and selling prices directly into the database, powering real-time billing lookups across the platform.

### 10.3 Dynamic Discount Rules & Promotional Coupons
Located at `/[Hname]/discount-schema/`:
- **Versatile Discount Methodologies**:
  - *Percentage Discounts* (e.g., $15\%$ concession on diagnostic imaging).
  - *Flat Monetary Rebates* (e.g., fixed fee deductions on health checkup packages).
  - *Buy-One-Get-One (BOGO)* / Complementary Packages (e.g., complimentary follow-up within 7 days).
- **Rule Constraints**: Features priority weighting, validity calendars, promotional coupon codes, and targeted item variant selection to avoid conflicting discount applications.

---

## 💳 Billing, Revenue Cycle & Claims Adjudication

The financial modules manage revenue cycle operations, patient collections, and third-party payer reconciliations.

### 11.1 Cash Point-of-Sale (POS) Settlement
Located at `billing/cash-billing/`:
- **Consolidated Patient Invoicing**: Combines outpatient consultation fees, laboratory investigation orders, radiology procedures, nursing care, and dispensed medications onto a single invoice.
- **Multi-Tender Payment Acceptance**: Settles invoices through multiple payment methods: Cash, Credit Cards, Debit Cards, Cheques, Wire Transfers (RTGS/NEFT), or Mobile UPI.
- **Receipt & Invoice Generation**: Generates itemized receipts displaying tax breakdowns, applied discounts, paid amounts, and outstanding balances.

### 11.2 Institutional & TPA Insurance Billing
Located at `billing/insurance-billing/`:
- **Third-Party Administrator (TPA) Integration**: Facilitates direct billing for corporate health schemes and private health insurers.
- **Co-Payment & Deductible Rules**: Calculates patient copay portions versus insurer liabilities based on policy parameters.
- **Pre-Authorization Verification**: Tracks insurer pre-approval reference codes and maximum financial coverage caps.

### 11.3 Third-Party Payer Claims Tracking & Reconciliation
Located at `billing/claims/`:
- **Claims Lifecycle Dashboard**: Tracks the status of submitted insurance claims through sequential stages: Draft, Submitted, Under Adjudication, Settled, or Rejected.
- **Reconciliation & Short-Settlement Tracking**: Records partial claim approvals and manages balance recovery from patients for disallowed expenses.

---

## ⚙️ The Metadata-Driven "Masters" Configuration Framework

The administrative foundation of HSMS is powered by its metadata-driven Masters Engine (`components/masters-form-page.tsx` and `lib/master-form-table.ts`). Instead of hardcoding dozens of identical database models and form components, HSMS uses declarative schema definitions to generate CRUD interfaces, validation pipelines, and database operations.

```
                          ┌──────────────────────────┐
                          │   Master Form Metadata   │
                          │ (Fields, Types, Rules)   │
                          └─────────────┬────────────┘
                                        │
                         ┌──────────────┴──────────────┐
                         ▼                             ▼
              ┌─────────────────────┐       ┌─────────────────────┐
              │ Dynamic UI Page     │       │ Schema Mapper       │
              │ (Search, Edit,      │       │ (lib/master-form-   │
              │  Validation, Lists) │       │  table.ts)          │
              └─────────────────────┘       └──────────┬──────────┘
                                                       │
                                            ┌──────────▼──────────┐
                                            │ PostgreSQL Database │
                                            │ (Pooled Connection) │
                                            └─────────────────────┘
```

### 12.1 The Dynamic Schema Engine Architecture
- **Declarative Form Configurations**: Every master page defines its input schema using typed metadata descriptors (`MastersFormField`), specifying field types (`text`, `number`, `select`, `multiselect`, `textarea`, `datetime-local`, `phone`), placeholder text, regular expression patterns, and min/max boundaries.
- **Automated Validation**: Form submissions are validated client-side against regex patterns and date rules before dispatching to the database.
- **Intelligent Database Column Mapping**: The engine reconciles camelCase frontend field names with snake_case database schema columns automatically:
  $$\text{"subLedgerName"} \longrightarrow \text{"sub\_ledger\_name"}$$
  $$\text{"consultantDoctorSchedule"} \longrightarrow \text{"consultant\_doctor\_schedule"}$$

---

### 12.2 Clinical Master Catalogs
Located in `app/[Hname]/masters/clinical-masters/`:

#### Allergy Master (`/allergy/`)
- **Attributes**: `code` (Text), `description` (Textarea), `symptoms` (LOV from Symptoms Master), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Catalogs environmental, dietary, and pharmaceutical allergies, enabling real-time contraindication alerts during physician prescribing.

#### Disease Master (`/disease/`)
- **Attributes**: `code` (Text), `description` (Textarea), `standardValueMinimum` (Number), `standardValueMaximum` (Number), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: ICD-aligned clinical disease registry establishing normal biomarker ranges for lab investigations and clinical diagnoses.

#### Medicine Usage Master (`/medicine-usage/`)
- **Attributes**: `code` (Auto-running Number), `medicineUsageMethod` (Text), `toBeTakenAt` (Multiselect: Morning, Mid-day, Evening, Bedtime, Need basis), `remarks` (Textarea), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Standardizes dosage administration schedules and timing tags across all prescription workflows.

#### Patient Details Master (`/patient-details/`)
- **Attributes**: `patientId` (Text), `patientName` (Text), `address` (Textarea), `country` (Select LOV), `state` (Cascading Select), `city` (Cascading Select), `zipCode` (6-digit Regex), `email` (Text), `phoneOffice` (10-digit), `phoneResi` (10-digit), `mobile` (10-digit), `hnNumber` (Text), `numberOfVisits` (Number), `lastVisitDateTime` (DateTime), `lastVisitDoctorName` (Text), `profession` (Text), `patientType` (LOV), `preferredPaymentType` (Cash/Card), `mediclaimPolicyAvailable` (Yes/No), `policyDetails` (Textarea), `linkedPatientId` (Select LOV), `relationshipShipLinkedPatient` (Spouse/Child/Parent/Sibling), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Authoritative clinical patient registry providing demographic foundation for medical records.

#### Patient Type Master (`/patient-type/`)
- **Attributes**: `code` (Text), `description` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Classifies patients into VIP, Staff, Corporate, or General categories to drive billing tariff adjustments.

#### Symptoms Master (`/symptoms/`)
- **Attributes**: `code` (Text), `description` (Textarea).
- **Purpose**: Standardized clinical symptom vocabulary for fast tagging during outpatient triage.

---

### 12.3 Consultant & Doctor Management Masters
Located in `app/[Hname]/masters/consultant-doctor-management/`:

#### Department Master (`/department-master/`)
- **Attributes**: `code` (Text), `departmentType` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Defines hospital departments (Cardiology, Orthopedics, Intensive Care, Diagnostic Radiology).

#### Consultant Doctor Master (`/consultant-doctor/`)
- **Attributes**: `code` (Text), `type` (Select: Consultant | Doctor), `doctorConsultantName` (Text), `address` (Textarea), `country` (Cascading LOV), `state` (Cascading LOV), `city` (Cascading LOV), `zipCode` (6-digit Regex), `email` (Text), `phoneOffice` (10-digit), `phoneResi` (10-digit), `mobile` (10-digit), `roomNo` (Text), `specialization` (Text), `registrationNumber` (Text), `clinic` (LOV from Department Master), `appointmentScheduleLimit` (Number), `bankBranch` (Text), `bankAccountNumber` (Text), `bankBranchCode` (Text), `payMode` (LOV from Pay Mode), `paymentTermsDays` (LOV from Payment Terms), `username` (Text), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Comprehensive physician credentialing database recording qualifications, licensing, room numbers, and financial disbursement details.

#### Consultant Doctor Schedule Master (`/consultant-doctor-schedule/`)
- **Attributes**: `doctorName` (LOV from Consultant Doctor), `appointmentFromDate` (Date), `appointmentToDate` (Date), `availableTimeFrom` (Time), `availableTimeTo` (Time), `daysAvailable` (Multiselect Days), `timeSlotMinutes` (Number: 10, 15, 20, 30), `activeFrom` (Date), `inactiveDateFrom` (Date).
- **Purpose**: Availability rules engine that generates the public and internal appointment booking matrices.

---

### 12.4 Lab & Hospital Facility Infrastructure Masters
Located in `app/[Hname]/masters/lab-hospital-facility-masters/`:

#### Bed Master (`/bed/`)
- **Attributes**: `code` (Alphanumeric), `description` (Text up to 500 chars), `rate` (Numeric Daily Rate), `ward` (LOV from Ward Master), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Tracks bed inventory, ward assignments, and daily occupancy billing rates.

#### Equipment Master (`/equipment-master/`)
- **Attributes**: `code` (Alphanumeric), `equipmentName` (Text), `usageRate` (Numeric hourly/procedure fee), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Catalogs medical diagnostic machinery (MRI, CT scanners, ultrasound, hemodialysis units) with procedure billing rates.

#### Laboratory Master (`/lab/`)
- **Attributes**: `labCode` (Alphanumeric), `labName` (Text), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Defines diagnostic testing laboratories (Pathology, Biochemistry, Microbiology, Histopathology).

#### Operation Theater Master (`/operation-theater/`)
- **Attributes**: `code` (Alphanumeric), `description` (Text), `location` (Floor/Wing), `ratePerDay` (Numeric), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Manages surgical theaters, scheduling boundaries, and procedure room charges.

#### Room Master (`/room-master/`)
- **Attributes**: `code` (Alphanumeric), `description` (Text), `roomType` (LOV from Room Type Master), `rate` (Numeric), `location` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Physical room inventory for patient admissions, linking rooms to room categories and tariff schedules.

#### Room Type Master (`/room-type/`)
- **Attributes**: `code` (Alphanumeric), `description` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Categorizes patient accommodations (General Ward, Semi-Private, Single Deluxe, Suite, Isolation).

#### Ward Master (`/ward/`)
- **Attributes**: `code` (Alphanumeric), `description` (Text), `rate` (Base Nursing Rate), `remarks` (Textarea), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Hospital floor wings and specialized nursing care zones (Maternity Ward, Pediatric Ward, Burn Unit, ICU).

---

### 12.5 Pharmacy, Supply Chain & Logistics Masters
Located in `app/[Hname]/masters/pharmacy-inventory-masters/`:

#### Hospital Master (`/hospital-master/`)
- **Attributes**: `code` (Numeric), `hospitalName` (Text), `date` (DateTime), `address` (Textarea), `country` (Cascading LOV), `state` (Cascading LOV), `city` (Cascading LOV), `zipCode` (Text), `email` (Text), `phoneOffice` (Text), `phoneResidence` (Text), `mobile` (Text), `contactPerson` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Multi-branch healthcare network registry managing facility profiles and tax credentials.

#### Item Category Master (`/item-category/`)
- **Attributes**: `groupCode` (Alphanumeric), `groupName` (Text).
- **Purpose**: Categorizes pharmaceuticals and surgical supplies (Antibiotics, Analgesics, Intravenous Fluids, PPE).

#### Item Master - Medicines & Consumables (`/item-master/`)
- **Attributes**: `itemCode` (Alphanumeric / Auto-running), `itemName` (Text), `itemCategory` (LOV), `purchaseUom` (LOV from UOM), `saleUom` (LOV from UOM), `conversionFactor` (Numeric), `lastPurchasePrice` (Display), `salesPrice` (Numeric), `medicineCombination` (Text), `currentStock` (Numeric), `minimumStockQty` (Numeric), `maximumStockQty` (Numeric), `manufacturer` (LOV), `lastPurchaseVendor` (Display), `activeFrom` (Date), `inactiveFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Central pharmaceutical formulary recording clinical combinations, package conversions, inventory boundaries, and pricing.

#### Item UOM Master (`/item-uom/`)
- **Attributes**: `uomCode` (Alphanumeric), `uomDescription` (Text).
- **Purpose**: Standardized inventory measurement units (Box, Strip, Bottle, Ampoule, Vial, Tablet, Kilogram).

#### Manufacturer Master (`/manufacturer/`)
- **Attributes**: `manufacturerCode` (Alphanumeric), `manufacturerName` (Text).
- **Purpose**: Directory of drug manufacturing corporations and medical technology suppliers.

#### Warehouse Master (`/warehouse-master/`)
- **Attributes**: `code` (Alphanumeric), `warehouseName` (Text), `address` (Textarea), `warehouseType` (Select: Central | Regional | Store | Transit), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Multi-depot storage network managing supply logistics across hospital facilities.

#### Service Master (`/service/`)
- **Attributes**: `code` (Alphanumeric), `description` (Text), `serviceRate` (Numeric Currency), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Master tariff list for non-pharmaceutical services (Doctor Consultation, Nursing Dressing, Physical Therapy).

#### Medical Certificate Master (`/medical-certificate/`)
- **Attributes**: `code` (Numeric), `description` (Text), `defaultMessage` (Textarea), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Legal certificate templates for medical leaves of absence, fitness certificates, and discharge notices.

---

### 12.6 Accounts, General Ledger & Finance Masters
Located in `app/[Hname]/masters/accounts-finance-masters/`:

#### Account Type Master (`/account-type/`)
- **Attributes**: `code` (Text), `description` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Core accounting classification (Current Asset, Fixed Asset, Current Liability, Long-Term Liability, Equity, Income, Expense).

#### Bank Master (`/bank-master/`)
- **Attributes**: `bankCode` (Text), `bankName` (Text), `branchName` (Text), `accountNumber` (Text), `ifscCode` (Text), `accountHolderName` (Text), `accountType` (Select: Savings | Current), `openingBalance` (Text), `status` (Select: Active | Inactive), `remarks` (Textarea).
- **Purpose**: Hospital bank accounts for transaction reconciliation, vendor payments, and credit card settlements.

#### Credit Card Type Master (`/credit-card-type-master/`)
- **Attributes**: `code` (Text), `cardType` (Text: Visa, MasterCard, Amex), `serviceChargePercentage` (Numeric), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Reconciles point-of-sale bank processing fees and merchant discount rates (MDR).

#### Currency Master (`/currency/`)
- **Attributes**: `code` (Text: USD, EUR, INR, GBP), `name` (Text).
- **Purpose**: Multi-currency valuation table supporting medical tourism and international billing.

#### Ledger Master (`/ledger-master/`)
- **Attributes**: `code` (Text), `ledgerName` (Text), `controlAccount` (Select: Yes | No), `ledgerType` (LOV from Ledger Type), `accountType` (LOV from Account Type), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: General ledger chart of accounts anchoring the hospital's double-entry financial system.

#### Ledger Type Master (`/ledger-type/`)
- **Attributes**: `code` (Text), `description` (Text), `ledgerPrefixCode` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Subdivides the general ledger into functional accounting groups.

#### Pay Mode Master (`/pay-mode/`)
- **Attributes**: `code` (Text), `description` (Text).
- **Purpose**: Standard settlement modes (Cash, Credit Card, Debit Card, Wire Transfer, UPI).

#### Payment Terms Master (`/payment-terms/`)
- **Attributes**: `code` (Text), `name` (Text), `type` (Select: Immediate | Days | Month), `days` (Range 1..31), `month` (Range 1..31), `description` (Text).
- **Purpose**: Defines credit duration and payment terms for institutional corporate clients and pharmaceutical vendors.

#### Sub-Ledger Master (`/sub-ledger-master/`)
- **Attributes**: `code` (Text), `subLedgerName` (Text), `ledger` (LOV from Ledger Master), `address` (Textarea), `country` (Cascading LOV), `state` (Cascading LOV), `city` (Cascading LOV), `zipCode` (Text), `email` (Text), `phoneOffice` (Text), `phoneResidence` (Text), `mobile` (Text), `taxRegistration1` (Text), `taxRegistration2` (Text), `taxRegistration3` (Text), `taxRegistration4` (Text), `bank` (LOV), `bankBranch` (Text), `bankAccountNumber` (Text), `bankBranchCode` (Text), `payMode` (LOV), `paymentTermsDays` (LOV), `contactPerson` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Subsidiary ledgers for tracking individual vendor payables, doctor payouts, and corporate accounts.

#### Financial Reason Master (`/reason/`)
- **Attributes**: `code` (Text), `description` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Audit classification codes for credit notes, invoice adjustments, and fee reversals.

---

### 12.7 Administrative & General Institutional Masters
Located in `app/[Hname]/masters/administrative-general-masters/`:

#### Holiday Master (`/holiday-master/`)
- **Attributes**: `code` (Text), `holidayName` (Text), `date` (DateTime), `holidayType` (LOV from Holiday Type), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Institutional holiday schedule that automatically blocks physician consultation slots.

#### Holiday Type Master (`/holiday-type/`)
- **Attributes**: `code` (Text), `description` (Text).
- **Purpose**: Classifies non-working days (National Holiday, Regional Holiday, Institutional Anniversary).

#### Administrative Reason Master (`/reason/`)
- **Attributes**: `code` (Text), `description` (Text), `activeFrom` (Date), `inactiveDateFrom` (Date), `inactiveReason` (Textarea).
- **Purpose**: Standardized reason codes for appointment cancellations, walk-in refusals, and administrative adjustments.

---

## 👥 User Administration & Role-Based Access Control (RBAC)

The security model of HSMS applies the principle of least privilege, ensuring staff members only access information essential to their clinical or operational roles.

### 13.1 Institutional Personas & Role Boundaries
- **System / Hospital Administrator**:
  - Full read/write authority across the entire platform.
  - Configures master data catalogs, financial ledgers, system user accounts, and security preferences.
  - Reviews hospital-wide audit trails, clinical records, and financial statements.
- **Consulting Physician / Doctor**:
  - Access restricted to assigned outpatient queues, consultation history records, and clinical charting.
  - Authors electronic prescriptions and reviews patient historical vitals.
- **Triage Nurse / Clinical Assistant**:
  - Manages outpatient check-in queues, admits walk-in arrivals, and records patient vitals.
  - Updates ward census lists and coordinates bed transfers.
- **Licensed Pharmacist**:
  - Operates the prescription dispensing monitor, manages OTC retail pharmacy sales, and enters warehouse receipts.
  - Updates item balances and monitors low-stock alerts.
- **Billing Officer / Cashier**:
  - Operates cash settlement counters, calculates insurance co-pays, applies approved discount schemas, and generates invoices.
- **Patient / Family Dependent**:
  - Access restricted to their self-service portal: booking consultations, managing family dependents, and reviewing historical consultation records.

### 13.2 Account Provisioning & Security Governance
Located at `/[Hname]/manage-users/`:
- **Server Action Mutations**: User provisioning, role reassignment, and account terminations execute through server actions (`app/actions/manage-users.ts`), keeping administrative mutations off exposed client-side REST routes.
- **Credential Protection**: Account passwords are automatically hashed with `bcrypt` prior to database writes.

---

## 🎨 Design System & Frontend Architecture

The user interface of HSMS is designed for data-intensive hospital workflows, emphasizing clarity, speed, and responsiveness.

### 14.1 Dashboard Shell & Responsive Layout Engine
- **Unified Shell (`components/dashboard-shell.tsx`)**: The entire application is framed by a shared layout containing a collapsible navigation sidebar, persistent top application header, tenant breadcrumb navigation, and user profile management menu.
- **Responsive Navigation**: Adapts seamlessly between full desktop workstations in consultation chambers and compact tablet displays used during mobile nursing rounds.
- **Hierarchical Breadcrumbs (`PageBreadCrumb.tsx`)**: Dynamically parses the multi-tenant URL path, rendering clickable navigational breadcrumbs that guide users through deeply nested master configuration trees.

### 14.2 Theme & Navigation State Synchronization
- **ThemeContext**: Supports high-contrast light and eye-friendly dark modes, persisting user preferences across page reloads.
- **SidebarContext**: Preserves navigation state (expanded vs. collapsed) in browser storage, maintaining user preferences throughout active sessions.
- **HospitalTimezoneContext**: Normalizes all date and time calculations to the hospital facility's physical timezone, preventing booking discrepancies when patients book from different timezones.

### 14.3 Accessible Vector System & Custom UI Primitives
- **Zero-Dependency Vector System (`components/icons/`)**: HSMS utilizes an internal SVG icon library optimized for medical iconography, avoiding bloated third-party icon packages.
- **Specialized Input Components**:
  - `PhoneInputField`: International phone number formatter ensuring clean, standardized 10-digit database storage.
  - `DatePicker`: Keyboard-accessible date selection interface built to handle birth dates and appointment schedules efficiently.

---

## 🗄️ Data Architecture, Connection Pooling & Server Actions

The persistence layer of HSMS combines PostgreSQL with Next.js 16 full-stack capabilities, balancing relational integrity with high-throughput concurrent performance.

### 15.1 PostgreSQL Connection Pooling & Transaction Management
Managed through `lib/db.ts`:
- **Connection Pooling**: Utilizes `pg.Pool` to maintain warm, reusable database client connections, preventing connection exhaustion under heavy hospital traffic.
- **SQL Sanitization**: All database interactions use parameterized SQL statements (`$1, $2, ...`) to eliminate SQL injection vulnerabilities.
- **Transaction Safety**: Multi-table updates—such as simultaneous appointment check-ins, patient registration backfilling, and queue token allocations—execute within atomic database transactions (`BEGIN` ... `COMMIT`), rolling back automatically if any stage fails.

### 15.2 Server Action Mutators vs. REST Route Handlers
- **Server Actions (`app/actions/`)**: Direct, type-safe RPC invocations handling authentication (`auth.ts`), user provisioning (`manage-users.ts`), tenant configuration (`tenant.ts`), and user profile settings (`user-settings.ts`).
- **REST Route Handlers (`app/api/[Hname]/...`)**: High-performance JSON endpoints serving tabular datasets, dynamic autocomplete lookups, and specialized operations:
  - `/appointments`: Daily schedule queries and calendar slot status evaluations.
  - `/doctor-profile`: Doctor biographical profiles and credentials.
  - `/forms/[table]`: Generic data access layer powering all metadata-driven master CRUD screens.
  - `/vitals`: Nursing triage data ingestion and retrieval.
  - `/check-in`: Reception desk check-in actions and walk-in token generation.

### 15.3 Field Normalization & Automated Schema Mapping
Managed by `lib/master-form-table.ts`:
- Converts camelCase frontend property keys into database-standard snake_case columns automatically:
  ```typescript
  columnNameFromFieldId("accountHolderName") // Returns "account_holder_name"
  columnNameFromFieldId("minimumStockQty")   // Returns "minimum_stock_qty"
  tableNameFromCardTitle("Bed Master")        // Returns "bed_master"
  ```
- This schema mapping pipeline enables new master entities to be added simply by defining form fields in the UI, without writing custom database access code.
