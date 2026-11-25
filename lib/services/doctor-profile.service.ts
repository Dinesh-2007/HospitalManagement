import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { quoteIdentifier } from "@/lib/master-form-table";

const TABLE_NAME = "doctor_profile";

export async function getDoctorProfile(
  hname: string,
  filters: {
    username?: string;
    doctorId?: string;
    doctorCode?: string;
    doctorName?: string;
  },
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const username = (filters.username ?? "").trim();
  const doctorId = (filters.doctorId ?? "").trim();
  const doctorCode = (filters.doctorCode ?? "").trim();
  const doctorName = (filters.doctorName ?? "").trim();

  if (!username && !doctorId && !doctorCode && !doctorName) {
    const res = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAME)} ORDER BY id DESC LIMIT 1`,
    );
    return res.rows[0] ?? null;
  }

  const conditions: string[] = [];
  const priorityCases: string[] = [];
  const params: string[] = [];

  if (username) {
    params.push(username);
    const p = `$${params.length}`;
    conditions.push(`username = ${p}`);
    priorityCases.push(`WHEN username = ${p} THEN 0`);
  }
  if (doctorId) {
    params.push(doctorId);
    const p = `$${params.length}`;
    conditions.push(`doctor_id = ${p}`);
    priorityCases.push(`WHEN doctor_id = ${p} THEN 1`);
  }
  if (doctorCode) {
    params.push(doctorCode);
    const p = `$${params.length}`;
    conditions.push(`doctor_code = ${p}`);
    priorityCases.push(`WHEN doctor_code = ${p} THEN 2`);
  }
  if (doctorName) {
    params.push(doctorName);
    const p = `$${params.length}`;
    const nameMatch = `(
      lower(trim(first_name)) = lower(trim(${p}))
      OR lower(trim(first_name)) LIKE lower(trim(${p})) || '%'
      OR lower(concat_ws(' ', first_name, last_name)) = lower(trim(${p}))
      OR lower(concat_ws(' ', first_name, last_name)) LIKE lower(trim(${p})) || '%'
      OR lower(trim(last_name)) = lower(trim(${p}))
      OR lower(trim(username)) = lower(trim(${p}))
      OR lower(trim(username)) LIKE lower(trim(${p})) || '%'
      OR lower(doctor_id) = lower(trim(${p}))
      OR lower(doctor_code) = lower(trim(${p}))
    )`;
    conditions.push(nameMatch);
    priorityCases.push(`WHEN ${nameMatch} THEN 3`);
  }

  const profileRows = await pool.query(
    `
      SELECT *
      FROM ${quoteIdentifier(TABLE_NAME)}
      WHERE ${conditions.join(" OR ")}
      ORDER BY CASE ${priorityCases.join(" ")} ELSE 4 END ASC, id DESC
      LIMIT 1
    `,
    params,
  );

  let profile: Record<string, unknown> | null =
    (profileRows.rows[0] as Record<string, unknown>) ?? null;

  if (!profile) {
    const masterConditions: string[] = [];
    const masterCases: string[] = [];
    const masterParams: string[] = [];

    if (username) {
      masterParams.push(username);
      const p = `$${masterParams.length}`;
      masterConditions.push(`username = ${p}`);
      masterCases.push(`WHEN username = ${p} THEN 0`);
    }
    if (doctorCode) {
      masterParams.push(doctorCode);
      const p = `$${masterParams.length}`;
      masterConditions.push(`code = ${p}`);
      masterCases.push(`WHEN code = ${p} THEN 1`);
    }
    if (doctorName) {
      masterParams.push(doctorName);
      const p = `$${masterParams.length}`;
      const mName = `(
        lower(trim(doctor_consultant_name)) = lower(trim(${p}))
        OR lower(trim(doctor_consultant_name)) LIKE lower(trim(${p})) || '%'
        OR lower(trim(username)) = lower(trim(${p}))
        OR lower(trim(username)) LIKE lower(trim(${p})) || '%'
        OR lower(code) = lower(trim(${p}))
      )`;
      masterConditions.push(mName);
      masterCases.push(`WHEN ${mName} THEN 2`);
    }
    if (doctorId) {
      masterParams.push(doctorId);
      const p = `$${masterParams.length}`;
      const mId = `(code = ${p} OR username = ${p})`;
      masterConditions.push(mId);
      masterCases.push(`WHEN ${mId} THEN 3`);
    }

    const masterRes = await pool.query(
      `
        SELECT *
        FROM consultant_doctor_master
        WHERE ${masterConditions.join(" OR ")}
        ORDER BY CASE ${masterCases.join(" ")} ELSE 4 END ASC
        LIMIT 1
      `,
      masterParams,
    );
    const masterRow = (masterRes.rows[0] as Record<string, unknown>) ?? null;

    if (masterRow) {
      profile = {
        doctor_id: masterRow.username || masterRow.code || "",
        doctor_code: masterRow.code || "",
        first_name:
          masterRow.doctor_consultant_name ??
          masterRow.doctorConsultantName ??
          masterRow.name ??
          "",
        last_name: "",
        mobile_number: masterRow.mobile || "",
        alternate_mobile_number:
          masterRow.phone_office ?? masterRow.phone_resi ?? "",
        email_id: masterRow.email || "",
        address: masterRow.address || "",
        country: masterRow.country || "",
        state: masterRow.state || "",
        city: masterRow.city || "",
        pincode: masterRow.zip_code || "",
        registration_number: masterRow.registration_number || "",
        specialization: masterRow.specialization || "",
        department: masterRow.clinic ?? masterRow.department ?? "",
        designation: masterRow.type || "",
        account_number: masterRow.bank_account_number || "",
        ifsc_code: masterRow.bank_branch_code || "",
        bank_name: masterRow.bank_branch || "",
        username: masterRow.username || "",
      };
    }
  }

  return profile;
}

export async function upsertDoctorProfile(
  hname: string,
  body: Record<string, unknown>,
): Promise<void> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const values = [
    String(body.doctorId ?? ""),
    String(body.doctorCode ?? ""),
    String(body.firstName ?? ""),
    String(body.lastName ?? ""),
    String(body.gender ?? ""),
    body.dateOfBirth ? String(body.dateOfBirth) : null,
    String(body.bloodGroup ?? ""),
    String(body.maritalStatus ?? ""),
    String(body.nationality ?? ""),
    String(body.profilePhoto ?? ""),
    String(body.mobileNumber ?? ""),
    String(body.alternateMobileNumber ?? ""),
    String(body.emailId ?? ""),
    String(body.personalEmail ?? ""),
    String(body.address ?? ""),
    String(body.country ?? ""),
    String(body.state ?? ""),
    String(body.city ?? ""),
    String(body.pincode ?? ""),
    String(body.registrationNumber ?? ""),
    String(body.medicalCouncilName ?? ""),
    body.registrationDate ? String(body.registrationDate) : null,
    body.licenseExpiryDate ? String(body.licenseExpiryDate) : null,
    String(body.mbbsCollegeName ?? ""),
    String(body.mbbsUniversity ?? ""),
    String(body.mbbsGraduationYear ?? ""),
    String(body.higherQualification ?? ""),
    String(body.higherQualificationInstitution ?? ""),
    String(body.higherQualificationCompletionYear ?? ""),
    String(body.specialization ?? ""),
    String(body.department ?? ""),
    String(body.designation ?? ""),
    String(body.licenseNumber ?? ""),
    String(body.experienceYears ?? ""),
    String(body.employeeType ?? ""),
    String(body.shift ?? ""),
    String(body.bankName ?? ""),
    String(body.accountHolderName ?? ""),
    String(body.accountNumber ?? ""),
    String(body.ifscCode ?? ""),
    String(body.panNumber ?? ""),
    String(body.aadhaarNumber ?? ""),
    String(body.documents ?? ""),
    String(body.documentName ?? ""),
    String(body.documentAttachment ?? ""),
    String(body.emergencyContacts ?? ""),
    String(body.workExperiences ?? ""),
    String(body.certifications ?? ""),
    String(body.username ?? ""),
  ];

  const existing = await pool.query(
    `SELECT id FROM ${quoteIdentifier(TABLE_NAME)} WHERE username = $1 LIMIT 1`,
    [String(body.username ?? "")],
  );

  if ((existing.rowCount ?? 0) > 0) {
    await pool.query(
      `
        UPDATE ${quoteIdentifier(TABLE_NAME)}
        SET doctor_id = $1,
            doctor_code = $2,
            first_name = $3,
            last_name = $4,
            gender = $5,
            date_of_birth = $6,
            blood_group = $7,
            marital_status = $8,
            nationality = $9,
            profile_photo = $10,
            mobile_number = $11,
            alternate_mobile_number = $12,
            email_id = $13,
            personal_email = $14,
            address = $15,
            country = $16,
            state = $17,
            city = $18,
            pincode = $19,
            registration_number = $20,
            medical_council_name = $21,
            registration_date = $22,
            license_expiry_date = $23,
            mbbs_college_name = $24,
            mbbs_university = $25,
            mbbs_graduation_year = $26,
            higher_qualification = $27,
            higher_qualification_institution = $28,
            higher_qualification_completion_year = $29,
            specialization = $30,
            department = $31,
            designation = $32,
            license_number = $33,
            experience_years = $34,
            employee_type = $35,
            shift = $36,
            bank_name = $37,
            account_holder_name = $38,
            account_number = $39,
            ifsc_code = $40,
            pan_number = $41,
            aadhaar_number = $42,
            documents = $43,
            document_name = $44,
            document_attachment = $45,
            emergency_contacts = $46,
            work_experiences = $47,
            certifications = $48,
            updated_at = NOW()
        WHERE username = $49
      `,
      values,
    );
  } else {
    await pool.query(
      `
        INSERT INTO ${quoteIdentifier(TABLE_NAME)} (
          doctor_id, doctor_code, first_name, last_name, gender, date_of_birth,
          blood_group, marital_status, nationality, profile_photo, mobile_number,
          alternate_mobile_number, email_id, personal_email, address,
          country, state, city, pincode, registration_number,
          medical_council_name, registration_date, license_expiry_date,
          mbbs_college_name, mbbs_university, mbbs_graduation_year,
          higher_qualification, higher_qualification_institution,
          higher_qualification_completion_year, specialization, department,
          designation, license_number, experience_years, employee_type, shift,
          bank_name, account_holder_name, account_number, ifsc_code, pan_number,
          aadhaar_number, documents, document_name, document_attachment,
          emergency_contacts, work_experiences, certifications, username
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          $11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
          $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,
          $31,$32,$33,$34,$35,$36,$37,$38,$39,$40,
          $41,$42,$43,$44,$45,$46,$47,$48,$49
        )
      `,
      values,
    );
  }
}
