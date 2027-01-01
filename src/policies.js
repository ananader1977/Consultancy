// Default texts for the legal pages a card-payment provider (e.g. Network International) asks to see on the
// website: Privacy Policy, Cancellation & Refund Policy, Service Delivery & Secure Payment.
// Stored as settings (editable in Admin -> Settings); first line = page title, blank line between sections.
// DRAFTS: the owner must confirm they match how the business really works before going live.

const CONTACT_EN = 'call or WhatsApp +971 52 806 6121, or email info@lamaalsafadi.ae';
const CONTACT_AR = 'اتصل بنا أو راسلنا عبر واتساب على ⁦+971 52 806 6121⁩، أو عبر البريد الإلكتروني info@lamaalsafadi.ae';

export const POLICY_DEFAULTS = {
  privacy_text: `Privacy Policy

1. Who we are
This website is operated by Lama Alsafadi Research & Experiment Development on Social Science, United Arab Emirates ("we", "us"). We handle your personal data in line with UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data.

2. What we collect
Your name, mobile number, email address, the appointment you book (service, date, time, session type) and its payment status. If you contact us, we keep the messages you send.

3. Card details
We never see, receive or store your card number, expiry date or security code. Card payments are made on the secure payment page of our payment provider, which handles your card details under its own security standards.

4. Why we use your data
Only to manage your booking: to confirm and change appointments, to take payment, to issue your invoice, to send confirmations and reminders by email and WhatsApp, and to answer your questions. We do not sell your data and we do not use it for advertising.

5. Who we share it with
Only with the providers needed to run the service (payment provider, email and WhatsApp delivery, hosting) and with the authorities when the law requires it. These providers may only use your data to provide their service to us.

6. How long we keep it
For as long as needed to provide the service and to keep the invoices and records that UAE tax and commercial law require us to keep. After that it is deleted or anonymised.

7. Security
Our website uses encrypted (HTTPS) connections, access to client data is limited to authorised staff, and administration areas are password protected.

8. Cookies
We only use what the site needs to work, such as remembering your language choice. We do not use advertising or tracking cookies.

9. Your rights
You can ask to see, correct or delete your personal data, or to object to how we use it, by contacting us. Please note that we may need to keep some records (for example invoices) as the law requires.

10. Contact
For any question about your data, ${CONTACT_EN}.`,

  privacy_text_ar: `سياسة الخصوصية

1. من نحن
يُدار هذا الموقع بواسطة لما الصفدي للدراسات الإجتماعية، دولة الإمارات العربية المتحدة ("نحن"). نتعامل مع بياناتك الشخصية وفق المرسوم بقانون اتحادي رقم 45 لسنة 2021 بشأن حماية البيانات الشخصية.

2. ما الذي نجمعه
اسمك ورقم جوالك وبريدك الإلكتروني وتفاصيل الموعد الذي تحجزه (الخدمة والتاريخ والوقت ونوع الجلسة) وحالة الدفع. وإذا تواصلت معنا فإننا نحتفظ بالرسائل التي ترسلها.

3. بيانات البطاقة
نحن لا نرى ولا نستلم ولا نحفظ رقم بطاقتك أو تاريخ انتهائها أو رمز الأمان. تتم مدفوعات البطاقات على صفحة الدفع الآمنة الخاصة بمزود خدمة الدفع، الذي يتعامل مع بيانات بطاقتك وفق معايير الأمان الخاصة به.

4. لماذا نستخدم بياناتك
فقط لإدارة حجزك: لتأكيد المواعيد وتغييرها، وتحصيل الدفع، وإصدار الفاتورة، وإرسال رسائل التأكيد والتذكير عبر البريد الإلكتروني وواتساب، والرد على استفساراتك. نحن لا نبيع بياناتك ولا نستخدمها للإعلانات.

5. مع من نشاركها
فقط مع الجهات اللازمة لتشغيل الخدمة (مزود خدمة الدفع، وإرسال البريد الإلكتروني وواتساب، والاستضافة) ومع الجهات الرسمية عندما يطلب القانون ذلك. ولا يجوز لهذه الجهات استخدام بياناتك إلا لتقديم خدمتها لنا.

6. مدة الاحتفاظ بها
نحتفظ بها للمدة اللازمة لتقديم الخدمة ولحفظ الفواتير والسجلات التي يلزمنا بها قانون الضرائب والقانون التجاري في الإمارات. وبعد ذلك تُحذف أو تُجهّل هويتها.

7. الأمان
يستخدم موقعنا اتصالات مشفرة (HTTPS)، ويقتصر الوصول إلى بيانات العملاء على الموظفين المصرح لهم، وصفحات الإدارة محمية بكلمة مرور.

8. ملفات تعريف الارتباط (الكوكيز)
نستخدم فقط ما يلزم لعمل الموقع، مثل تذكر اللغة التي اخترتها. ولا نستخدم ملفات الإعلانات أو التتبع.

9. حقوقك
يمكنك طلب الاطلاع على بياناتك الشخصية أو تصحيحها أو حذفها، أو الاعتراض على طريقة استخدامها، من خلال التواصل معنا. يرجى العلم أننا قد نحتاج إلى الاحتفاظ ببعض السجلات (مثل الفواتير) وفق ما يقتضيه القانون.

10. التواصل
لأي استفسار بخصوص بياناتك، ${CONTACT_AR}.`,

  refund_text: `Cancellation & Refund Policy

1. Cancelling your appointment
You can request to cancel an appointment up to 24 hours before its start time, using "Manage booking" on this website. Requests are reviewed by our team and you are notified of the decision by email.

2. Refunds
If your cancellation is approved, the full amount you paid is returned to you in UAE Dirhams (AED) by the same method you paid with:
- Card: returned to the same card. Banks usually take 5 to 14 working days to show it on your statement.
- Bank transfer: returned to the account it came from within 7 working days.
- Cash: returned in cash at our office.

3. Changing your appointment
You can move your appointment free of charge up to 3 hours before it, using "Manage booking". Each booking can be changed up to 2 times within 30 calendar days.

4. When no refund is given
No refund is given when the appointment is missed, or when a cancellation is requested less than 24 hours before the appointment. You can still change the appointment as described above, if the 3-hour limit has not passed.

5. If we cannot hold your session
If we have to cancel or cannot deliver your session, you can choose a new time free of charge or receive a full refund.

6. Payment errors
If you were charged twice, or charged for a booking that was not confirmed, contact us and the amount will be returned in full.

7. How to contact us
To ask about a refund, ${CONTACT_EN}. Please quote your booking reference.`,

  refund_text_ar: `سياسة الإلغاء واسترداد المبالغ

1. إلغاء الموعد
يمكنك طلب إلغاء الموعد حتى 24 ساعة قبل وقت بدايته، من خلال "إدارة الحجز" في هذا الموقع. يراجع فريقنا الطلبات ويتم إبلاغك بالقرار عبر البريد الإلكتروني.

2. استرداد المبالغ
في حال الموافقة على الإلغاء، يُعاد إليك كامل المبلغ المدفوع بالدرهم الإماراتي وبنفس وسيلة الدفع التي استخدمتها:
- البطاقة: يُعاد المبلغ إلى البطاقة نفسها. وعادةً تحتاج البنوك من 5 إلى 14 يوم عمل ليظهر المبلغ في كشف الحساب.
- التحويل البنكي: يُعاد المبلغ إلى الحساب الذي حُوّل منه خلال 7 أيام عمل.
- النقد: يُعاد المبلغ نقداً في مكتبنا.

3. تغيير الموعد
يمكنك نقل موعدك مجاناً حتى 3 ساعات قبل الموعد من خلال "إدارة الحجز"، ويمكن تغيير كل حجز مرتين كحد أقصى خلال 30 يوماً تقويمياً.

4. حالات عدم استرداد المبلغ
لا يُسترد المبلغ عند عدم الحضور في الموعد، أو عند طلب الإلغاء قبل أقل من 24 ساعة من الموعد. ويمكنك مع ذلك تغيير الموعد كما هو موضح أعلاه إذا لم تنقضِ مهلة الـ 3 ساعات.

5. إذا تعذر علينا تقديم جلستك
إذا اضطررنا لإلغاء جلستك أو تعذر علينا تقديمها، يمكنك اختيار موعد جديد مجاناً أو استرداد المبلغ كاملاً.

6. أخطاء الدفع
إذا خُصم المبلغ منك مرتين، أو خُصم لحجز لم يتم تأكيده، تواصل معنا وسيُعاد المبلغ كاملاً.

7. للتواصل معنا
للاستفسار عن استرداد مبلغ، ${CONTACT_AR}. يرجى ذكر رقم الحجز.`,

  delivery_text: `Service Delivery & Secure Payment

1. What you are buying
A one-hour appointment (session) with us, booked on this website. It is a service: nothing is shipped and there are no physical goods.

2. How the service is delivered
- Online sessions are held by phone call, Zoom or Botim, as you choose when booking. Joining details are sent to you by email or WhatsApp.
- Office sessions take place at our office address shown on this website and in your confirmation.
Sessions take place Monday to Saturday between 9:00 AM and 6:00 PM (Dubai time), at the time you booked.

3. Confirmation
Your booking is confirmed as soon as payment is received. You then get a confirmation message and an invoice by email.

4. Prices and currency
All prices are in UAE Dirhams (AED). VAT is not applicable. The total is shown before you pay. There are no hidden fees.

5. Payment methods
- Card: Visa and Mastercard, paid on the secure page of our payment provider (Network International). Your bank may ask you to confirm the payment with 3-D Secure. We never see or store your card details.
- Bank transfer and cash (office sessions): available when shown at checkout. The appointment is held for the period shown, and is confirmed once we receive your payment.

6. If payment is not completed
Your chosen time is held for 10 minutes for card payments. If payment is not completed, the time is released automatically and no booking is made.

7. Complaints
If you have a problem with a payment or a session, contact us first and we will do our best to solve it quickly.

8. Governing law
These terms are governed by the laws of the United Arab Emirates.

9. Contact
${CONTACT_EN}.`,

  delivery_text_ar: `تقديم الخدمة والدفع الآمن

1. ما الذي تشتريه
جلسة مدتها ساعة واحدة معنا، تُحجز عبر هذا الموقع. هذه خدمة: لا يتم شحن أي شيء ولا توجد سلع مادية.

2. كيف تُقدَّم الخدمة
- تُعقد الجلسات عن بُعد عبر مكالمة هاتفية أو زوم أو بوتيم حسب اختيارك عند الحجز، وتُرسل إليك تفاصيل الانضمام عبر البريد الإلكتروني أو واتساب.
- تُعقد الجلسات الحضورية في عنوان مكتبنا الموضح في هذا الموقع وفي رسالة التأكيد.
تُعقد الجلسات من الاثنين إلى السبت بين الساعة 9:00 صباحاً و6:00 مساءً بتوقيت دبي، في الوقت الذي حجزته.

3. التأكيد
يتم تأكيد حجزك فور استلام الدفع. وتصلك بعدها رسالة تأكيد وفاتورة عبر البريد الإلكتروني.

4. الأسعار والعملة
جميع الأسعار بالدرهم الإماراتي. ضريبة القيمة المضافة غير مطبقة. يظهر الإجمالي قبل الدفع، ولا توجد رسوم خفية.

5. وسائل الدفع
- البطاقة: فيزا وماستركارد، وتُدفع على الصفحة الآمنة لمزود خدمة الدفع (نتورك إنترناشيونال). قد يطلب منك بنكك تأكيد الدفع عبر 3-D Secure. نحن لا نرى بيانات بطاقتك ولا نحفظها.
- التحويل البنكي والنقد (للجلسات الحضورية): متاحان عند ظهورهما في صفحة الدفع. يُحجز الموعد للمدة الموضحة، ويتم تأكيده عند استلام الدفع.

6. إذا لم يكتمل الدفع
يُحجز الوقت الذي اخترته لمدة 10 دقائق عند الدفع بالبطاقة. وإذا لم يكتمل الدفع يُلغى حجز الوقت تلقائياً ولا يتم الحجز.

7. الشكاوى
إذا واجهت مشكلة في الدفع أو في الجلسة، تواصل معنا أولاً وسنبذل جهدنا لحلها بسرعة.

8. القانون الواجب التطبيق
تخضع هذه الشروط لقوانين دولة الإمارات العربية المتحدة.

9. التواصل
${CONTACT_AR}.`,
};

export const POLICY_DOCS = ['terms', 'privacy', 'refund', 'delivery'];

/** Rewrites VAT / "tax invoice" wording in a stored text (EN or AR) to "VAT is not applicable" / "invoice". */
export function stripVat(t) {
  return [
    ['Prices and VAT', 'Prices'], [/Prices are in UAE Dirhams \(AED\) and include (VAT at 5%|5% VAT)\./g, 'Prices are in UAE Dirhams (AED). VAT is not applicable.'],
    [/All prices are in UAE Dirhams \(AED\) and include 5% VAT\./g, 'All prices are in UAE Dirhams (AED). VAT is not applicable.'], [/ \(including VAT\)/g, ''],
    [/\bA tax invoice/g, 'An invoice'], [/\ba tax invoice/g, 'an invoice'], [/tax invoice/g, 'invoice'],
    ['الأسعار وضريبة القيمة المضافة', 'الأسعار'], [/بالدرهم الإماراتي وتشمل ضريبة القيمة المضافة( بنسبة)? 5%\./g, 'بالدرهم الإماراتي. ضريبة القيمة المضافة غير مطبقة.'],
    [/ \(شاملاً ضريبة القيمة المضافة\)/g, ''], ['الفاتورة الضريبية', 'الفاتورة'], ['فاتورة ضريبية', 'فاتورة'],
  ].reduce((x, [a, b]) => x.replaceAll(a, b), t);
}
