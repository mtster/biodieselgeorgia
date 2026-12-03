/**
 * Translation Dictionary for Biodiesel Georgia (ბიოდიზელი ჯორჯია)
 * Centralized Georgian terms and common phrases to maintain clean and consistent translations.
 */

export const formatPhone = (val: string | undefined | null, sep: string = ' '): string => {
  if (!val) return '';
  let digits = val.replace(/[^0-9]/g, '');
  if (!digits) return '';

  let hasPlus = val.trim().startsWith('+');
  
  if (hasPlus || (digits.startsWith('995') && digits.length >= 11)) {
    let right = digits.startsWith('995') ? digits.slice(3) : digits;
    
    // Landline starting with 032 or 32
    if (right.startsWith('032')) {
      let chunks: string[] = [];
      if (right.length > 0) chunks.push(right.slice(0, 3));
      if (right.length > 3) chunks.push(right.slice(3, 4));
      if (right.length > 4) chunks.push(right.slice(4, 6));
      if (right.length > 6) chunks.push(right.slice(6, 8));
      if (right.length > 8) chunks.push(right.slice(8, 10));
      let tail = chunks.join(sep);
      if (right.length > 10) tail += sep + right.slice(10);
      return '+995' + sep + tail;
    }
    
    if (right.startsWith('32')) {
      let chunks: string[] = [];
      if (right.length > 0) chunks.push(right.slice(0, 2));
      if (right.length > 2) chunks.push(right.slice(2, 3));
      if (right.length > 3) chunks.push(right.slice(3, 5));
      if (right.length > 5) chunks.push(right.slice(5, 7));
      if (right.length > 7) chunks.push(right.slice(7, 9));
      let tail = chunks.join(sep);
      if (right.length > 9) tail += sep + right.slice(9);
      return '+995' + sep + tail;
    }

    let chunks: string[] = [];
    if (right.length > 0) chunks.push(right.slice(0, 3));
    if (right.length > 3) chunks.push(right.slice(3, 5));
    if (right.length > 5) chunks.push(right.slice(5, 7));
    if (right.length > 7) chunks.push(right.slice(7, 9));
    let tail = chunks.join(sep);
    if (right.length > 9) tail += sep + right.slice(9);
    return '+995' + sep + tail;
  }
  
  // Landline 032 (e.g. 032 2 11 12 23)
  if (digits.startsWith('032')) {
    let chunks: string[] = [];
    if (digits.length > 0) chunks.push(digits.slice(0, 3));
    if (digits.length > 3) chunks.push(digits.slice(3, 4));
    if (digits.length > 4) chunks.push(digits.slice(4, 6));
    if (digits.length > 6) chunks.push(digits.slice(6, 8));
    if (digits.length > 8) chunks.push(digits.slice(8, 10));
    let tail = chunks.join(sep);
    if (digits.length > 10) tail += sep + digits.slice(10);
    return tail;
  }

  // Standard mobile (e.g. 555 11 12 23)
  let chunks: string[] = [];
  if (digits.length > 0) chunks.push(digits.slice(0, 3));
  if (digits.length > 3) chunks.push(digits.slice(3, 5));
  if (digits.length > 5) chunks.push(digits.slice(5, 7));
  if (digits.length > 7) chunks.push(digits.slice(7, 9));
  let tail = chunks.join(sep);
  if (digits.length > 9) tail += sep + digits.slice(9);
  return tail;
};

export const formatContactPhone = formatPhone;

export const formatWorkingHours = (val: string) => {
  let cleaned = val.replace(/[^0-9]/g, '').slice(0, 8);
  if (cleaned.length === 0) return '';
  let res = cleaned.slice(0, 2);
  if (cleaned.length >= 3) res += ':' + cleaned.slice(2, 4);
  if (cleaned.length >= 5) res += ' - ' + cleaned.slice(4, 6);
  if (cleaned.length >= 7) res += ':' + cleaned.slice(6, 8);
  return res;
};

export const LANG = {
  // Navigation & Sections
  brand: 'ბიოდიზელი ჯორჯია',
  portalVersion: 'პორტალი v2.0',
  dashboard: 'პანელი',
  analytics: 'ანალიტიკა',
  suppliers: 'მომწოდებლები',
  communications: 'კომუნიკაციები',
  orders: 'შეკვეთები',
  employees: 'მომხმარებლები',
  reports: 'რეპორტები',
  lookups: 'პარამეტრები',
  history: 'ცვლილებების ისტორია',
  settings: 'პარამეტრები',
  logout: 'გამოსვლა',
  structureDesc: 'სტრუქტურის აღწერა',

  // Roles & Privileges
  actions: {
    save: 'მონაცემების შენახვა',
    cancel: 'გაუქმება',
    delete: 'წაშლა',
    edit: 'რედაქტირება',
    add: 'დამატება',
    importExcel: 'Excel-იდან იმპორტი',
    newSupplier: 'ახალი მომწოდებელი',
    newComm: 'ახალი კომუნიკაცია',
  },

  roles: {
    admin: 'ადმინისტრატორი',
    manager: 'მენეჯერი',
  },
};

const GEORGIAN_DICTIONARY: Record<string, string> = {
  "Management Panel": "მართვის პანელი",
  "Here you can manage suppliers, plan collection orders, monitor warehouse balances and view detailed analytics.": "აქ შეგიძლიათ მართოთ მომწოდებლები, დაგეგმოთ შეკვეთები, აკონტროლოთ საწყობის ნაშთები და იხილოთ დეტალური ანალიტიკა.",
  "Total Volume (Actual)": "ჯამური მოცულობა (ფაქტობრივი)",
  "Drivers": "მძღოლები",
  "Latest Active Orders": "უახლესი აქტიური შეკვეთები",
  "Latest Completed Orders": "დღევანდელი შესრულებული შეკვეთები",
  "Today's Completed Orders": "დღევანდელი შესრულებული შეკვეთები",
  "No completed orders today": "დღეს შესრულებული შეკვეთები არ მოიძებნა",
  "No matching orders found": "შესაბამისი შეკვეთები ვერ მოიძებნა",
  "Order Pickup / Dropoff": "შეკვ. გამოტანა/წამოღება",
  "Fact Qty": "ფაქტ. რაოდენობა",
  "Fact Pickup / Dropoff": "ფაქტ. გამოტანა/დატოვება",
  "Completed At": "შესრულდა",
  "Search by trade name...": "ძებნა ობიექტის დასახელებით...",
  "View All": "ყველას ნახვა",
  "View": "ნახვა",
  "Qty": "რაოდენობა",
  "Operations Status": "ოპერაციების სტატუსი",
  "Total Vehicles:": "ტრანსპორტის რაოდენობა:",
  "Active Locations:": "აქტიური ლოკაციები:",
  "Collected Oil:": "შეგროვებული ზეთი:",
  "The system automatically notifies the accountant once the driver completes an order.": "სისტემა ავტომატურად აცნობებს ბუღალტერს, როგორც კი მძღოლი დაასრულებს შეკვეთას.",
  "Unspecified": "არ არის მითითებული",
  "Unknown Supplier": "უცნობი მომწოდებელი",
  // General Buttons & Actions
  "Save": "შენახვა",
  "Save and Order": "შენახვა და შეკვეთა",
  "Add and Order": "დამატება და შეკვეთა",
  "Save and Reminder": "შენახვა და შეხსენება",
  "Add and Reminder": "დამატება და შეხსენება",
  "Frequency in weeks": "სიხშირე კვირებში",
  "სიხშირე კვირებში": "სიხშირე კვირებში",
  "Save Changes": "ცვლილებების შენახვა",
  "Reset to Default": "ნაგულისხმევის აღდგენა",
  "Cancel": "გაუქმება",
  "Delete": "წაშლა",
  "User Account Details": "მომხმარებლის ანგარიშის დეტალები",
  "Permissions": "უფლებები",
  "Completion Time": "დასრულების დრო",
  "დასრულების დრო": "დასრულების დრო",
  "Today's Orders": "დღევანდელი შეკვეთები",
  "Discard": "წაშლა",
  "Edit": "რედაქტირება",
  "Add": "დამატება",
  "Close": "დახურვა",
  "Go Back": "უკან დაბრუნება",
  "Search": "ძებნა",
  "Fill Dummy": "ტესტური შევსება",
  "Filter by period": "პერიოდით ფილტრაცია",
  "Create": "შექმნა",
  "Log Out": "გამოსვლა",
  "Staff": "პერსონალი",
  "Administrator": "ადმინისტრატორი",
  "Manager": "მენეჯერი",
  "Driver": "მძღოლი",

  // Side Navigation & Tabs
  "Dashboard": "პანელი",
  "Suppliers": "მომწოდებლები",
  "Communications": "კომუნიკაციები",
  "Orders": "შეკვეთები",
  "Reports": "რეპორტები",
  "Settings": "პარამეტრები",
  "Users": "მომხმარებლები",
  "Cities": "ქალაქები",
  "Directions": "მიმართულება",
  "mimartulebebi": "მიმართულება",
  "mimartuleba": "მიმართულება",
  "vada": "ვადა",
  "Vada": "ვადა",
  "overdue_threshold_days": "ვადა",
  "Understood": "გასაგებია",
  "Deletion Blocked": "წაშლა შეზღუდულია",
  "Direction is required.": "მიმართულება სავალდებულოა",
  "Direction": "მიმართულება",
  "Add New Direction": "ახალი მიმართულების დამატება",
  "Direction Details": "მიმართულების დეტალები",
  "Create New Direction": "ახალი მიმართულების შექმნა",
  "e.g. East Route": "მაგ: აღმოსავლეთის მარშრუტი",
  "Delete Direction?": "წაშალოთ მიმართულება?",
  "Are you sure you want to delete direction": "დარწმუნებული ხართ, რომ გსურთ წაშალოთ მიმართულება",
  "It will hide it from the UI immediately. This action is soft-deleted in the database.": "ეს დაუყოვნებლივ დამალავს მას ინტერფეისიდან. ეს მოქმედება არის პროგრამული წაშლა ბაზაში.",
  "Vehicles": "ტრანსპორტი",
  "Warehouses": "საწყობები",
  "Changes History": "ცვლილებების ისტორია",
  "Supplier Save Error": "მომწოდებლის შენახვის შეცდომა",
  "Order Save Error": "შეკვეთის შენახვის შეცდომა",
  "Supplier Delete Error": "მომწოდებლის წაშლის შეცდომა",
  "Order Delete Error": "შეკვეთის წაშლის შეცდომა",
  "Delete Error": "წაშლის შეცდომა",
  "Authentication / Sync Error": "ავტორიზაციის / სინქრონიზაციის შეცდომა",

  // Suppliers / Vendors
  "Supplier": "მომწოდებელი",
  "Add Supplier": "მომწოდებლის დამატება",
  "Core Parameters": "ძირითადი პარამეტრები",
  "Trade Name": "სავაჭრო სახელი",
  "Trade/Commercial Name": "სავაჭრო სახელი",
  "Legal Name": "იურიდიული დასახელება",
  "Legal/Registered Name (Company Name)": "იურიდიული დასახელება",
  "Identification Code": "საიდენტიფიკაციო კოდი",
  "Code": "კოდი",
  "Company Code": "კომპანიის კოდი",
  "Phone": "ტელეფონი",
  "Address": "მისამართი",
  "Status": "სტატუსი",
  "Type": "ტიპი",
  "Payment Method": "გადახდის მეთოდი",
  "Cash": "ნაღდი",
  "Bank Transfer": "ანგარიშსწორება",
  "Price Rate (per Litre)": "ფასი (ლიტრზე)",
  "Base Price per Litre": "ფასი (ლიტრზე)",
  "Base Price per Litre (₾)": "ფასი (ლიტრზე)",
  "Assigned Base Warehouse": "მინიჭებული საწყობი",
  "Exact Address": "ზუსტი მისამართი",
  "Exact Address (Details, Floor, Entry)": "ზუსტი მისამართი",
  "Supplier / Vendor Status": "სტატუსი",
  "Active": "აქტიური",
  "Under Negotiation": "მოლაპარაკების პროცესში",
  "Cancelled": "დახურული",
  "Closed": "დახურული",
  "Seasonal": "სეზონური",
  "Unclear": "გაურკვეველი",
  "gegmiuri": "გეგმიური",
  "monday": "ორშაბათი",
  "tuesday": "სამშაბათი",
  "wednesday": "ოთხშაბათი",
  "thursday": "ხუთშაბათი",
  "friday": "პარასკევი",
  "saturday": "შაბათი",
  "sunday": "კვირა",
  "Day of the week *": "კვირის დღე *",
  "Day of the week": "კვირის დღე",
  "Barrels Amount": "კასრების რაოდენობა",
  "Sales Manager": "გაყიდვების მენეჯერი",
  "Operation Manager": "ოპერაციების მენეჯერი",
  "Working Hours": "სამუშაო საათები",
  "City": "ქალაქი",
  "e.g. Tbilisi": "მაგ: თბილისი",
  "District": "რაიონი",
  "City Details": "ქალაქის დეტალები",
  "Create New City": "ახალი ქალაქის შექმნა",
  "Districts": "რაიონები",
  "New district name...": "რაიონის სახელი...",
  "IBAN / Bank Account": "IBAN / საბანკო ანგარიში",
  "Contacts": "კონტაქტი",
  "Contact": "კონტაქტი",
  "Select contact...": "აირჩიეთ კონტაქტი...",

  "Add Supplier Contact": "მომწოდებლის კონტაქტის დამატება",
  "Contact Name": "კონტაქტის სახელი",
  "Contact Name *": "საკონტაქტო პირის სახელი *",
  "Mobile Phone Number": "მობილურის ნომერი",
  "Mobile Phone Number *": "მობილური ტელეფონის ნომერი *",
  "Add Contact": "კონტაქტის დამატება",
  "Save Contact": "კონტაქტის შენახვა",
  "No contacts recorded": "კონტაქტები არ არის დამატებული",
  "No contacts recorded.": "კონტაქტები არ არის დამატებული",
  "Edit Contact Person": "საკონტაქტო პირის რედაქტირება",
  "Add Contact Person": "საკონტაქტო პირის დამატება",
  "Contact Person": "კონტაქტი",
  "Confirm": "დადასტურება",
  "Position / Role": "თანამდებობა / როლი",
  "Accountant": "ბუღალტერი",
  "accountant": "ბუღალტერი",
  "Director/Owner": "დირექტორი",
  "Director": "დირექტორი",
  "director": "დირექტორი",
  "manager": "მენეჯერი",
  "Manage": "მართვა",
  "purchasing_head": "შესყიდვების ჯგუფის ხელმძღვანელი",
  "Object Number": "ობიექტის ნომერი",
  "object_number": "ობიექტის ნომერი",
  "Cook": "მზარეული",
  "cook": "მზარეული",
  "Operator": "ოპერატორი",
  "operator": "ოპერატორი",
  "driver": "მძღოლი",
  "Assistant": "დამხმარე",
  "assistant": "დამხმარე",
  "Warehouse Manager": "საწყობის მენეჯერი",
  "warehouse_manager": "საწყობის მენეჯერი",
  "Modify": "რედაქტირება",
  "Operations Mgr": "ოპერაციების მენეჯერი",
  "Other Position": "სხვა",
  "other": "სხვა",
  "Other": "სხვა",
  "active": "აქტიური",
  "inactive": "არააქტიური",
  "Inactive": "არააქტიური",
  "Admin": "ადმინი",
  "Purchasing Group Leader": "შესყიდვების ჯგუფის ხელმძღვანელი",
  "Purchasing Manager": "შესყიდვების მენეჯერი",
  "Logistics Manager": "ლოჯისტიკის მენეჯერი",
  "Logistics/Driver": "ლოჯისტი/მძღოლი",
  "Driver Assistant": "მძღოლის დამხმარე",
  "driver_assistant": "მძღოლის დამხმარე",
  "Email Address *": "ელ.ფოსტა *",
  "Short Note (e.g. call instructions)": "მოკლე ჩანაწერი (მაგ: ზარის ინსტრუქცია)",
  "Please fill in contact name and phone number": "გთხოვთ შეავსოთ საკონტაქტო პირის სახელი და ტელეფონის ნომერი",

  "Comments": "კომენტარები",
  "Supplier Comments": "მომწოდებლის კომენტარები",
  "Add to Order": "შეკვეთაში დამატება",
  "Added to Order": "დამატებულია შეკვეთაში",
  "Added": "დამატებულია",
  "No comments attached to this supplier": "მომწოდებელს არ აქვს მიმაგრებული კომენტარები",
  "This supplier does not have any saved notes yet.": "ამ მომწოდებელს ჯერ არ აქვს შენახული შენიშვნები.",
  "Comments attached to this supplier. Use the button to attach any comment to the order dispatch.": "მომწოდებელზე მიმაგრებული კომენტარები. გამოიყენეთ ღილაკი შეკვეთაში გადასატანად მძღოლებისთვის.",
  "Remove from order comments": "შეკვეთის კომენტარებიდან ამოშლა",
  "Add to order comments": "შეკვეთის კომენტარებში დამატება",
  "Already added to order comments": "უკვე დამატებულია შეკვეთის კომენტარებში",
  "Add Comment": "კომენტარის დამატება",
  "Save Comment": "კომენტარის შენახვა",
  "No comments": "კომენტარები არ არის",
  "No comments.": "კომენტარები არ არის",
  "No previous interactions logged for this supplier.": "ამ მომწოდებლისთვის წინა ინტერაქციები არ არის.",
  "Write specific supplier memo here...": "დაწერეთ მომწოდებლის კონკრეტული მემო აქ...",
  "Submit": "შენახვა",
  "No communications": "კომუნიკაციები არ არის",
  "System": "სისტემა",
  "Discard Comment": "კომენტარის წაშლა",
  "Discard Comment?": "კომენტარის წაშლა",
  "Are you sure you want to discard this comment?": "დარწმუნებული ხართ, რომ გსურთ ამ კომენტარის წაშლა?",
  "Are you sure you want to delete comment": "დარწმუნებული ხართ, რომ გსურთ კომენტარის",
  "deletion text ending": "წაშლა?",

  // Communications
  "New Communication": "ახალი კომუნიკაცია",
  "Add Communication": "კომუნიკაციის დამატება",
  "Save Communication": "კომუნიკაციის შენახვა",
  "Edit Communication": "კომუნიკაციის რედაქტირება",
  "Date & Time": "თარიღი და დრო",
  "Interaction/Details": "ინტერაქციის დეტალები",
  "Interaction Details / Comment": "ინტერაქციის დეტალები / კომენტარი",
  "Logged By": "ავტორი",
  "Responsible": "პასუხისმგებელი",
  "User Rep": "წარმომადგენელი",
  "Responsible User": "პასუხისმგებელი პირი",
  "Task Status": "დავალების სტატუსი",
  "Reminder Due Time": "შეხსენების დრო",
  "Notes / Discussion Content": "შენიშვნები / დისკუსიის შინაარსი",
  "Action": "აქტივობა",
  "Reminder": "შეხსენება",
  "Task": "დავალება",
  "Pending": "მოლოდინში",
  "In Progress": "მიმდინარეობს",
  "Completed": "დასრულებული",
  "Created": "შეიქმნა",
  "Created At": "შეიქმნა",
  "Created By": "შექმნა",
  "შექმნა": "შექმნა",
  "Scheduled": "გეგმიური",
  "გეგმიური": "გეგმიური",
  "შეიქმნა": "შეიქმნა",
  "ავზების წამოღება": "ავზების წამოღება",
  "ავზების დატოვება": "ავზების დატოვება",
  "Tanks to Bring": "ავზების წამოღება",
  "Tanks to Leave": "ავზების დატოვება",
  "No previous interactions logged for this supplier": "ამ მომწოდებლისთვის წინა ინტერაქციები არ არის.",
  "Direct / No contact selected": "კონტაქტი არ არის არჩეული",
  "Supplier / Subject": "მომწოდებელი",
  "Operator / User": "ოპერატორი / მომხმარებელი",
  "Interaction Comment": "ინტერაქციის კომენტარი",
  "Reminder Time": "შეხსენების დრო",
  "All Types": "ყველა ტიპი",
  "All Responsible": "ყველა პასუხისმგებელი",
  "All Statuses": "ყველა სტატუსი",
  "All Users": "ყველა მომხმარებელი",
  "Search communications logs...": "ძებნა კომუნიკაციებში...",
  "No communication records found.": "კომუნიკაციის ჩანაწერები არ მოიძებნა.",
  "Interaction Type": "ინტერაქციის ტიპი",
  "Date & Time *": "თარიღი და დრო *",
  "User Rep *": "წარმომადგენელი *",
  "Responsible User *": "პასუხისმგებელი პირი *",
  "Task Status *": "დავალების სტატუსი *",
  "Supplier *": "მომწოდებელი *",
  "Comment *": "კომენტარი *",
  "Select Employee": "აირჩიეთ თანამშრომელი",
  "Type to search supplier...": "ჩაწერეთ მომწოდებლის მოსაძებნად...",
  "Comment": "კომენტარი",
  "e.g. Phone call completed, promised dispatch on Monday...": "მაგ: სატელეფონო საუბარი შედგა, დაგვპირდა გამოგზავნას ორშაბათს...",
  "Delete Log Entry": "კომუნიკაციის წაშლა",
  "Are you sure you want to delete this communication log entry?": "დარწმუნებული ხართ, რომ გსურთ ამ ჩანაწერის წაშლა?",
  "Are you sure you want to delete this communication log entry? This operation is permanent.": "დარწმუნებული ხართ, რომ გსურთ ამ ჩანაწერის წაშლა?",
  "Confirm Bulk Logs Deleted": "არჩეული კომუნიკაციების წაშლა",
  "Confirm Bulk Communications Deleted": "არჩეული კომუნიკაციების წაშლა",
  "Confirm Bulk Suppliers Deleted": "არჩეული მომწოდებლების წაშლა",
  "Confirm Bulk Deletion": "არჩეული მომწოდებლების წაშლა",
  "Confirm Bulk Orders Deleted": "არჩეული შეკვეთების წაშლა",
  "Delete Order": "შეკვეთის წაშლა",
  "No, Keep Them": "არა, დატოვება",
  "Please enter a comment": "გთხოვთ შეიყვანოთ კომენტარი",
  "Supplier is required": "მომწოდებელი სავალდებულოა",
  "Please select a supplier from the list": "გთხოვთ აირჩიოთ მომწოდებელი სიიდან",
  "Comment is required": "კომენტარი სავალდებულოა",
  "Date is required": "თარიღი სავალდებულოა",
  "Responsible user is required": "პასუხისმგებელი პირი სავალდებულოა",
  "Columns Manager": "სვეტების მართვა",
  "Are you sure you want to delete": "დარწმუნებული ხართ, რომ გსურთ წაშალოთ",
  "Are you sure you want to permanently delete": "დარწმუნებული ხართ, რომ გსურთ სამუდამოდ წაშალოთ",
  "selected communication entries": "არჩეული კომუნიკაციის ჩანაწერი",
  "selected suppliers": "არჩეული მომწოდებელი",
  "This cannot be undone.": "ამ მოქმედების გაუქმება შეუძლებელია.",
  "This action cannot be undone.": "ამ მოქმედების გაუქმება შეუძლებელია.",
  "Yes, Delete": "დიახ, წაშლა",
  "Default": "ნაგულისხმევი",
  "Add New Column": "ახალი სვეტის დამატება",
  "Enter column name...": "შეიყვანეთ სვეტის სახელი...",

  // Misc
  "Yes": "დიახ",
  "No": "არა",
  "Primary Contact": "პირველადი კონტაქტი",
  "Mark as Primary": "პირველადად მონიშვნა",
  "Delete Log": "ჩანაწერის წაშლა",
  "Discard Supplier?": "მომწოდებლის წაშლა?",
  "Are you sure you want to delete supplier": "დარწმუნებული ხართ, რომ გსურთ წაშალოთ მომწოდებელი",
  "Showing": "ნაჩვენებია",
  "to": "-",
  "of": "დან",
  "records": "ჩანაწერიდან",
  "No records found.": "ჩანაწერები ვერ მოიძებნა.",
  "Previous": "წინა",
  "Previous Communications": "წინა კომუნიკაციები",
  "Next": "შემდეგი",
  "Today": "დღეს",
  "Yesterday": "გუშინ",
  "This Week": "ამ კვირაში",
  "Last Week": "წინა კვირას",
  "This Month": "ამ თვეში",

  // Months
  "January": "იანვარი",
  "February": "თებერვალი",
  "March": "მარტი",
  "April": "აპრილი",
  "May": "მაისი",
  "June": "ივნისი",
  "July": "ივლისი",
  "August": "აგვისტო",
  "September": "სექტემბერი",
  "October": "ოქტომბერი",
  "November": "ნოემბერი",
  "December": "დეკემბერი",
  "January 2026": "იანვარი 2026",
  "February 2026": "თებერვალი 2026",
  "March 2026": "მარტი 2026",
  "April 2026": "აპრილი 2026",
  "May 2026": "მაისი 2026",
  "June 2026": "ივნისი 2026",
  "July 2026": "ივლისი 2026",
  "August 2026": "აგვისტო 2026",
  "September 2026": "სექტემბერი 2026",
  "October 2026": "ოქტომბერი 2026",
  "November 2026": "ნოემბერი 2026",
  "December 2026": "დეკემბერი 2026",
  "January 2025": "იანვარი 2025",
  "February 2025": "თებერვალი 2025",
  "March 2025": "მარტი 2025",
  "April 2025": "აპრილი 2025",
  "May 2025": "მაისი 2025",
  "June 2025": "ივნისი 2025",
  "July 2025": "ივლისი 2025",
  "August 2025": "აგვისტო 2025",
  "September 2025": "სექტემბერი 2025",
  "October 2025": "ოქტომბერი 2025",
  "November 2025": "ნოემბერი 2025",
  "December 2025": "დეკემბერი 2025",

  // Orders: Navigation & general labels
  "New Order": "ახალი შეკვეთა",
  "Actions": "ქმედებები",
  "SMS Logs": "SMS ლოგები",
  "Assign Driver": "ეკიპაჟის მინიჭება",
  "Assign Crew": "ეკიპაჟის მინიჭება",
  "Order": "შეკვეთა",
  "Search dispatches by supplier trade name, legal entity, or document coordinate...": "ძებნა მომწოდებლის დასახელებით, იურიდიული პირით, მისამართით ან დოკუმენტის კოდით...",
  "ძებნა მომწოდებლის დასახელებით, იურიდიული პირით, მისამართით ან დოკუმენტის კოდით...": "ძებნა მომწოდებლის დასახელებით, იურიდიული პირით, მისამართით ან დოკუმენტის კოდით...",
  "Registered": "რეგისტრირებული",
  "Driver Assigned": "მძღოლი მინიჭებულია",
  "Picked Up": "გატანილია",
  "Cancel & Delete Order?": "გაუქმება და შეკვეთის წაშლა?",
  "Are you sure you want to completely cancel and soft delete high-priority order dispatch": "დარწმუნებული ხართ, რომ გსურთ მთლიანად გააუქმოთ და წაშალოთ მაღალი პრიორიტეტის შეკვეთა",
  "Are you sure you want to soft delete": "გსურთ წაშალოთ",
  "selected orders": "არჩეული შეკვეთა",
  "They will hide from the UI immediately.": "ისინი დაუყოვნებლივ გაქრება ინტერფეისიდან.",
  "No active collection order entries were located.": "აქტიური შეკვეთის ჩანაწერები ვერ მოიძებნა.",
  "registered": "რეგისტრირებული",
  "driver_assigned": "მძღოლი მინიჭებულია",
  "picked_up": "გატანილია",
  "completed": "დასრულებული",
  "cancelled": "გაუქმებული",
  "uncompleted": "დაუსრულებელი",
  "dausrulebeli": "დაუსრულებელი",
  "gauqmebuli": "გაუქმებული",

  // Orders: Column Headers & Labels
  "Date": "თარიღი",
  "Time": "დრო",
  "Time *": "დრო *",
  "Searching...": "იძებნება...",
  "Searching": "იძებნება",
  "Clear": "გასუფთავება",
  "Clear time": "დროის გასუფთავება",
  "Doc Num": "დოკუმენტის კოდი",
  "Document Code": "დოკუმენტის კოდი",
  "Warehouse": "საწყობი",
  "Dispatch Date": "შეკვეთის თარიღი",
  "Order Date": "შეკვეთის თარიღი",
  "Planned Qty": "შეკვ. რაოდენობა",
  "Planned": "შეკვ. რაოდენობა",
  "Order Qty": "შეკვ. რაოდენობა",
  "Order Qty (L)": "შეკვ. რაოდენობა",
  "Fact QTY": "ფაქტ. რაოდენობა",
  "Fact Qty (L)": "ფაქტ. რაოდენობა",
  "Dropoff Tanks": "შეკვ. დატოვება",
  "Dropoff": "შეკვ. დატოვება",
  "Order Dropoff": "შეკვ. დატოვება",
  "Fact Tank Dropoff": "ფაქტ. დატოვება",
  "Fact Dropoff": "ფაქტ. დატოვება",
  "Pickup Tanks": "შეკვ. გამოტანა",
  "Pickup": "შეკვ. გამოტანა",
  "Order Pickup": "შეკვ. გამოტანა",
  "Fact Tank Pickup": "ფაქტ. გამოტანა",
  "Fact Pickup": "ფაქტ. გამოტანა",
  "Operations Manager": "შექმნა",
  "Sel": "მონ",

  // Orders Form Fields captions & validation errors
  "Core Transaction Details": "შეკვეთის ძირითადი დეტალები",
  "Supplier / Vendor Restaurant": "მომწოდებელი / რესტორანი",
  "Document Dispatch ID": "დოკუმენტის კოდი",
  "Order Dispatch Date": "შეკვეთის გატანის თარიღი",
  "Planned QTY (L)": "გეგმიური რაოდენობა (ლ)",
  "Tanks Dropoff": "ავზების დატოვება",
  "Tanks Pickup": "ავზების წამოღება",
  "Fulfillment Status": "შესრულების სტატუსი",
  "Fact QTY (L)": "ფაქტობრივი რაოდენობა (ლ)",
  "Fulfillment Clock & Calendar Details": "შესრულების დრო და კალენდარი",
  "PRIORITY UX": "პრიორიტეტული UX",
  "Specify Pickup Time First": "ჯერ მიუთითეთ გატანის დრო",
  "Override Standard Date Selection?": "სტანდარტული თარიღის შეცვლა?",
  "By default, order registers today's date context.": "ნაგულისხმევად შეკვეთა რეგისტრირდება დღევანდელი თარიღით.",
  "Hours": "საათი",
  "Mins": "წუთი",
  "Handover Comments / Navigation Note on Location": "გადაცემის კომენტარები / ნავიგაციის ჩანაწერი ლოკაციაზე",
  "Operations Vehicle Crew": "ლოჯისტიკის ეკიპაჟი",
  "Assigned Fleet Driver": "მინიჭებული მძღოლი",
  "Operations Dispatcher / Co-Driver Helper": "ოპერაციების დისპეტჩერი / დამხმარე მძღოლი",
  "Assigned Vehicle Plate Asset": "მინიჭებული ტრანსპორტი",
  "Select Driver": "აირჩიეთ მძღოლი",
  "Select Vehicle": "აირჩიეთ ტრანსპორტი",
  "Select Companion": "აირჩიეთ დამხმარე",
  "Select Assistant": "აირჩიეთ დამხმარე",
  "No suppliers found matching": "მომწოდებელი არ მოიძებნა მითითებული სახელით",
  
  "Please select a Supplier / Vendor.": "გთხოვთ აირჩიოთ მომწოდებელი.",
  "Please select a Base Destination Warehouse.": "გთხოვთ აირჩიოთ დანიშნულების საწყობი.",
  "Document dispatch number is required.": "დოკუმენტის გატანის ნომერი სავალდებულიოა.",
  "Please select an Assigned Fleet Driver.": "გთხოვთ აირჩიოთ მინიჭებული მძღოლი.",
  "Please select an Assigned Vehicle.": "გთხოვთ აირჩიოთ მინიჭებული ტრანსპორტი.",
  "Please specify Actual Volume Received (Liters) for completed orders.": "გთხოვთ მიუთითოთ მიღებული ფაქტობრივი მოცულობა (ლიტრებში).",

  // SMS Logs & Assign modal
  "SMS Logs (Fulfillment Dispatches)": "SMS ლოგები (შეკვეთის შესრულება)",
  "System notifications auto-delivered to accounting logs upon successful driver pickup sequence:": "ავტომატური სისტემური შეტყობინებები ბუღალტრული აღრიცხვისთვის მძღოლის მიერ გატანისას:",
  "No notifications recorded.": "შეტყობინებები არ არის ჩაწერილი.",
  "Assign Driver (": "ეკიპაჟის მინიჭება (",
  "Assign Crew (": "ეკიპაჟის მინიჭება (",
  "Vehicle": "ტრანსპორტი",
  "Companion": "დამხმარე",
  "Assign": "მინიჭება",

  // Reports
  "Orders by Period": "გამოტანები პერიოდის მიხედვით",
  "გამოტანები პერიოდის მიხედვით": "გამოტანები პერიოდის მიხედვით",
  "შეკვეთები პერიოდის მიხედვით": "გამოტანები პერიოდის მიხედვით",
  "Review orders by custom period with factual pickup quantities, city, and manager breakdown.": "იხილეთ გამოტანები პერიოდის მიხედვით ფაქტიური რაოდენობებით, ქალაქისა და მენეჯერების ჭრილში.",
  "Period Analysis": "პერიოდის ანალიზი",
  "Orders by Vehicle": "გამოტანები ტრანსპორტების მიხედვით",
  "გამოტანები ტრანსპორტების მიხედვით": "გამოტანები ტრანსპორტების მიხედვით",
  "Review orders by transport vehicles with factual pickup quantities, city, and warehouse breakdown.": "იხილეთ გამოტანები ტრანსპორტების მიხედვით ფაქტიური რაოდენობებით, ქალაქისა და საწყობების ჭრილში.",
  "Vehicle Analysis": "ტრანსპორტის ანალიზი",
  "Orders by Warehouses": "შეკვეთები საწყობების მიხედვით",
  "Review orders and factual collected volumes segregated by storage warehouses and locations.": "იხილეთ შეკვეთები და ფაქტიური რაოდენობები საწყობებისა და ლოკაციების მიხედვით.",
  "Warehouse Audit": "საწყობის აუდიტი",
  "Delivered Orders by Suppliers": "მიწოდებული შეკვეთები მომწოდებლების მიხედვით",
  "Review total liters, visit counts, and total cost aggregated per individual commercial supplier.": "იხილეთ ჯამური ლიტრები, ვიზიტების რაოდენობა და ჯამური ღირებულება თითოეული მომწოდებლის ჭრილში.",
  "Supplier Insights": "მომწოდებლის ანალიტიკა",
  "Delivered Orders by Regions": "მიწოდებული შეკვეთები რეგიონების მიხედვით",
  "Analyze localized biodiesel feedstock collections by regional city and municipality districts.": "გააანალიზეთ ბიოდიზელის ნედლეულის შეგროვება რეგიონალური ქალაქებისა და მუნიციპალიტეტების მიხედვით.",
  "Geographic Analysis": "გეოგრაფიული ანალიზი",
  "Delivered Orders by Managers": "მიწოდებული შეკვეთები მენეჯერების მიხედვით",
  "Measure manager performance in servicing accounts, visit coordinates, and total values.": "შეაფასეთ მენეჯერების მუშაობა ლოკაციების მომსახურების, ვიზიტებისა და ჯამური მაჩვენებლების მიხედვით.",
  "Staff Ledger": "პერსონალის უწყისი",
  "Tanks Turnover by Suppliers": "კასრების ბრუნვა მომწოდებლების მიხედვით",
  "Audit dropoff ledger operations, initial container balance, filled count, and final storage balance.": "კასრების ბრუნვის აუდიტი, საწყისი ნაშთი, სავსე კასრები და საბოლოო ნაშთი.",
  "Logistics Turnover": "ლოგისტიკის ბრუნვა",
  "Last Deliveries Tracker": "ვადაგადაცილებული მომწოდებლები",
  "Monitor temporal intervals and safety alert coordinates since the final commercial delivery date.": "აკონტროლეთ დროითი ინტერვალები ბოლო კომერციული მიწოდების თარიღის შემდეგ.",
  "Activity History": "აქტივობის ისტორია",
  "Last Deliveries": "ვადაგადაცილებული მომწოდებლები",
  "Days Overdue": "ვადაგადაცილებული დღეები",

  "Search suppliers by name, legal entity or taxation credentials...": "მოძებნეთ მომწოდებლები სახელით, იურიდიული პირით ან საგადასახადო მონაცემებით...",
  "Search regions by city name or district representation...": "მოძებნეთ რეგიონები ქალაქის სახელით ან რაიონით...",
  "Search managers by employee legal name...": "მოძებნეთ მენეჯერები თანამშრომლის სახელით...",
  "Search suppliers by name, code, or account managers...": "ძებნა მომწოდებლის სახელით, კოდით ან მენეჯერით...",
  "Search last deliveries by company, code, manager, city, region, or status...": "ძებნა კომპანიით, კოდით, მენეჯერით, ქალაქით, რეგიონით ან სტატუსით...",
  "All Cities": "ყველა ქალაქი",
  "All Directions": "ყველა მიმართულება",
  "Region": "რეგიონი",
  "All Regions": "ყველა რეგიონი",
  "All Managers": "ყველა მენეჯერი",
  "All Warehouses": "ყველა საწყობი",
  "Picked Up Quantity (L)": "გამოტანილი რაოდენობა(ლ)",
  "Delivered Quantity (L)": "შემოტანილი რაოდენობა(ლ)",

  "Company Name": "კომპანიის დასახელება",
  "Visits Amount": "ვიზიტების რაოდენობა",
  "Oil Amount (Liters)": "ზეთის რაოდენობა (ლიტრები)",
  "Cost (₾)": "ღირებულება (₾)",
  "No matching supplier records found.": "შესაბამისი მომწოდებლის ჩანაწერები ვერ მოიძებნა.",
  "TOTAL SUMMARY": "შეჯამება",
  "active suppliers": "აქტიური მომწოდებელი",
  "active regions": "აქტიური რეგიონი",
  "No matching regional record aggregates found.": "რეგიონალური ჩანაწერების აგრეგატები ვერ მოიძებნა.",
  "Region (District)": "რეგიონი (რაიონი)",
  "Manager Name": "მენეჯერის სახელი",
  "No matching manager record aggregates found.": "მენეჯერების ჩანაწერების აგრეგატები ვერ მოიძებნა.",
  "active managers": "აქტიური მენეჯერი",
  "Opening Balance": "საწყისი ნაშთი",
  "Filled": "სავსე",
  "Returned": "დაბრუნებული",
  "Final Balance": "საბოლოო ნაშთი",
  "No matching supplier records found for tank turnovers.": "კასრების ბრუნვის შესაბამისი ჩანაწერები ვერ მოიძებნა.",
  "Company Trade Name": "კომპანიის დასახელება",
  "Creation Timestamp": "შექმნის თარიღი",
  "Latest Comment": "კომენტარი",
  "Orders Report": "შეკვეთები",
  "Orders Ledger": "შეკვეთების რეესტრი",
  "Review orders list with company trade name, creation timestamp, and latest handover comment.": "შეკვეთების სია დეტალური ინფორმაციით, მისამართებითა და ლოჯისტიკური მონაცემებით.",
  "კომპანიის დასახელება": "კომპანიის დასახელება",
  "საწყობი": "საწყობი",
  "კონტაქტი": "კონტაქტი",
  "დოკუმენტის კოდი": "დოკუმენტის კოდი",
  "შეკვეთის გატანის თარიღი": "შეკვეთის გატანის თარიღი",
  "გეგმ. რაოდენობა(ლ)": "გეგმ. რაოდენობა(ლ)",
  "გამოტანა": "გამოტანა",
  "დატოვება": "დატოვება",
  "ფაქტ. რაოდენობა(ლ)": "ფაქტ. რაოდენობა(ლ)",
  "ფაქტ. გამოტანა": "ფაქტ. გამოტანა",
  "ფაქტ. დატოვება": "ფაქტ. დატოვება",
  "კომენტარი": "კომენტარი",
  "ტრანსპორტი": "ტრანსპორტი",
  "მძღოლი": "მძღოლი",
  "დამხმარე": "დამხმარე",
  "total active suppliers": "აქტიური მომწოდებელი ჯამში",
  "Days Since Last Delivery": "ბოლო მიწოდებიდან გასული დღეები",
  "Last Delivery Date": "ბოლო მიწოდების თარიღი",
  "No delivery coordinates records located.": "მიწოდების კოორდინატები ვერ მოიძებნა.",
  "Average Innactivity": "საშუალო უმოქმედობა",
  "days average": "დღე საშუალოდ",
  "monitored suppliers": "ვადაგადაცილებული მომწოდებელი",
  "Calculating live overdue statuses...": "ვადაგადაცილებული მომწოდებლები იძებნება",
  "Select a Direction": "აირჩიეთ მიმართულება",
  "Final Delivery Date": "ბოლო მიწოდების თარიღი",
  "Days Ago": "დღის წინ",
  "No deliveries": "მიწოდება არ არის",
  "City / Region": "ქალაქი / რეგიონი",
  "No matching supplier records found for last deliveries.": "ბოლო მიწოდების შესაბამისი ჩანაწერები ვერ მოიძებნა.",
  "Avg:": "საშუალოდ:",
  "days": "დღე",
  "Refresh": "განახლება",
  "Retry": "თავიდან ცდა",
  "Failed to load report data. Please try again.": "რეპორტის მონაცემების ჩატვირთვა ვერ მოხერხდა. გთხოვთ სცადოთ თავიდან.",

  // Settings & Vehicles / Warehouses / Cities additions
  "None": "არცერთი",
  "Unassigned": "გაუნაწილებელი",
  "Manage Asset": "მონაცემების მართვა",
  "Add New Vehicle": "ტრანსპორტის დამატება",
  "Vehicle Specifications": "ტრანსპორტის დეტალები",
  "Add Vehicle to Fleet": "ტრანსპორტის დამატება",
  "License Plate Number": "სახელმწიფო ნომერი",
  "e.g. AA-123-BB": "მაგ: AA-123-BB",
  "Vehicle Brand / Model": "ბრენდი / მოდელი",
  "e.g. Mercedes Sprinter": "მაგ: Mercedes Sprinter",
  "Select a City": "აირჩიეთ ქალაქი",
  "Assigned Warehouse": "მინიჭებული საწყობი",
  "Select a Warehouse": "აირჩიეთ საწყობი",
  "Assigned Default Driver": "მინიჭებული მძღოლი",
  "Assigned Co-Driver / Companion": "მეწყვილე / დამხმარე",
  "Decommission vehicle?": "ჩამოვწეროთ ტრანსპორტი?",
  "Are you sure you want to delete vehicle license plate": "დარწმუნებული ხართ, რომ გსურთ წაშალოთ ტრანსპორტი სახელმწიფო ნომრით",
  "This will mark it as soft-deleted and prevent active log assignments.": "ეს მონიშნავს მას როგორც წაშლილს და შეზღუდავს აქტიურ რეისებში მის გამოყენებას.",
  "districts active": "რაიონი აქტიურია",

  // Warehouses
  "Active Storage Unit": "აქტიური საცავი",
  "Configure Cards": "ბარათების მართვა",
  "Add New Warehouse": "საწყობის დამატება",
  "Warehouse Specifications": "საწყობის დეტალები",
  "Add Warehouse": "საწყობის დამატება",
  "Warehouse / Storage Facility Name": "საწყობის / საცავის სახელი",
  "e.g. Tbilisi Central Depot": "მაგ: თბილისის ცენტრალური საწყობი",
  "Delete warehouse?": "წაშალოთ საწყობი?",
  "Are you sure you want to permanently delete warehouse": "დარწმუნებული ხართ, რომ გსურთ სამუდამოდ წაშალოთ საწყობი",
  
  // History / Logs & Table
  "Change History": "ცვლილებების ისტორია",
  "Search change history logs...": "მოძებნეთ ცვლილებების ისტორიის ჟურნალი...",
  "Old Value": "ძველი მნიშვნელობა",
  "New Value": "ახალი მნიშვნელობა",
  "No change history logs match current filters.": "ცვლილებების ისტორიის ჟურნალი არ ემთხვევა მოცემულ ფილტრებს.",
  "User": "მომხმარებელი",
  "All Operations": "ყველა ოპერაცია",
  "Operation": "ოპერაცია",
  "All Fields": "ყველა ველი",
  "Field": "ველი",

  // Operational Database Audit Labels
  "insert": "შექმნა",
  "insert_warehouse": "საწყობის შექმნა",
  "update": "განახლება",
  "delete": "წაშლა",
  "create": "შექმნა",
  "status": "სტატუსი",
  "phone": "ტელეფონი",
  "address": "მისამართი",
  "city_id": "ქალაქი",
  "warehouse_id": "საწყობი",
  "payment_method": "გადახდის მეთოდი",
  "price_rate": "ტარიფი",
  "barrels_amount": "კასრების რაოდენობა",
  "is_active": "აქტიურია",
  "name": "სახელი",
  "plate_number": "სახელმწიფო ნომერი",
  "model": "მოდელი",
  "driver_id": "მძღოლი",
  "companion_id": "დამხმარე მძღოლი",

  // Roles & Companion labels
  "companion": "დამხმარე",
  "none": "არცერთი",

  // Period / Calendar Presets
  "Start Date": "დან",
  "End Date": "მდე",
  "From": "დან",
  "To": "მდე",
  "Clear Dates": "თარიღების გასუფთავება",
  "Tomorrow": "ხვალ",

  // Additional translations requested
  "All Districts": "ყველა უბანი",
  "All Sales Managers": "ყველა გაყიდვების მენეჯერი",
  "All Operation Managers": "ყველა ოპერაციების მენეჯერი",
  "Taxation ID": "საიდენტიფიკაციო კოდი",
  "Rate (₾)": "ტარიფი (₾)",
  "Location": "მდებარეობა",
  "Assigned Code": "მინიჭებული კოდი",
  "Additional Contacts": "დამატებითი კონტაქტები",
  "Memos / Internal Notes": "შიდა ჩანიშვნები",
  "No Contact": "კონტაქტი არ არის",
  "Search...": "ძებნა...",
  "Active Orders": "აქტიური შეკვეთები",
  "Fetching older entries...": "ჩანაწერების ძებნა",
  "Search contact name, phone or company...": "ძებნა სახელით, ტელეფონით ან კომპანიით...",
  "Search suppliers by trade name, legal entity, or registered taxation ID coordinates...": "ძებნა მომწოდებლის დასახელებით, იურიდიული პირით, ს/კ, კოდით ან მისამართით...",
  "Search suppliers by trade name, legal entity, taxation ID, company code or address...": "ძებნა მომწოდებლის დასახელებით, იურიდიული პირით, ს/კ, კოდით ან მისამართით...",
  "Add New User": "მომხმარებლის დამატება",
  "Add New City": "ქალაქის დამატება",
  "Biodiesel Georgia": "ბიოდიზელი ჯორჯია",
  "Welcome to Biodiesel Georgia Portal": "კეთილი იყოს თქვენი მობრძანება ბიოდიზელი ჯორჯიას პორტალზე",
  "No custom privileges": "სპეციალური პრივილეგიების გარეშე",
  "Privileges": "პრივილეგიები",
  "Personal ID": "პირადი ნომერი",
  "Personal ID (11 digits)": "პირადი ნომერი (11 ციფრი)",
  "Email Address": "ელ. ფოსტის მისამართი",
  "Email or Username": "ელ. ფოსტა ან მომხმარებლის სახელი",
  "Email": "ელ. ფოსტა",
  "Role / Designation": "როლი / დანიშნულება",
  "Assigned Warehouse (Optional)": "მიმაგრებული საწყობი (არასავალდებულო)",
  "Assigned Supplier *": "მინიჭებული მომწოდებელი *",
  "Select a Supplier": "აირჩიეთ მომწოდებელი",
  "Select a Warehouse (Unassigned)": "აირჩიეთ საწყობი (მიუმაგრებელი)",
  "Menu Permissions": "მენიუს ნებართვები",
  "Edit Permissions": "რედაქტირების ნებართვები",
  "Modules / Pages": "მოდულები / გვერდები",
  "Profile Information": "პროფილის ინფორმაცია",
  "Full Name": "სრული სახელი",
  "Password": "პაროლი",
  "Password (min. 6 symbols)": "პაროლი (მინ. 6 სიმბოლო)",
  "Change Password (min. 6 symbols)": "პაროლის შეცვლა (მინ. 6 სიმბოლო)",
  "Change Password (Optional)": "პაროლის შეცვლა (არასავალდებულო)",
  "Change Password": "პაროლის შეცვლა",
  "Show Password": "პაროლის ჩვენება",
  "Hide Password": "პაროლის დამალვა",
  "Username": "მომხმარებლის სახელი",
  "Username / Email": "მომხმარებლის სახელი / ელ.ფოსტა",
  "Supplier Login Account": "მომწოდებლის ანგარიში",
  "Leave blank to keep existing password": "დატოვეთ ცარიელი არსებული პაროლის შესანარჩუნებლად",
  "Enter password": "შეიყვანეთ პაროლი",
  "Either both fields must be filled to create/edit an account, or both must be empty to save without/delete access.": "ანგარიშის შესაქმნელად/რედაქტირებისთვის ორივე ველი უნდა შეივსოს, ან ორივე უნდა იყოს ცარიელი წვდომის გარეშე შესანახად.",
  "Username is required when password is provided.": "მომხმარებლის სახელი სავალდებულოა პაროლის მითითებისას.",
  "Password is required when username is provided or changed.": "პაროლი სავალდებულოა მომხმარებლის სახელის მითითებისას ან შეცვლისას.",
  "Failed to create or update supplier login account": "მომწოდებლის მომხმარებლის ანგარიშის შექმნა ან განახლება ვერ მოხერხდა",
  "All": "ყველა",
  "Remove User?": "წაშალოთ მომხმარებელი?",
  "Are you sure you want to completely delete user account profile for": "დარწმუნებული ხართ, რომ გსურთ სრულად წაშალოთ მომხმარებლის პროფილი: ",
  "This is a permanent administrative soft-deletion.": "ეს არის შეუმცდარი ადმინისტრაციული წაშლა.",
  "Remove Supplier?": "მომწოდებლის წაშლა",
  "This supplier profile coordinates will be soft deleted.": "ეს მომწოდებლის პროფილი წაიშლება.",
  "No, Go Back": "არა, უკან დაბრუნება",
  "Administrator (Admin)": "ადმინისტრატორი (Admin)",
  "Supplier (Vendor)": "მომწოდებელი",
  "Role": "როლი",
  "Blocked": "დაბლოკილი",
  "Your user account has been blocked by administrators.": "თქვენი მომხმარებელი დაბლოკილია ადმინისტრატორის მიერ.",
  "Unknown": "უცნობი",
  "User Management": "მომხმარებლების მართვა",
  "Assigned Tasks Only": "მხოლოდ მინიჭებული დავალებები",
  "Analytics": "ანალიტიკა",
  "Location Parameters": "ლოკაციის პარამეტრები",
  "Management & Operations": "მართვა და ოპერაციები",
  "zednadebit raodenoba": "ზედნადებით რაოდენობა",
  "Waybill Quantity": "ზედნადებით რაოდენობა",
  "Delete Column?": "წავშალოთ სვეტი?",
  "Are you sure you want to delete this custom column? This will remove it from the table.": "დარწმუნებული ხართ, რომ გსურთ ამ სვეტის წაშლა? ეს მას ცხრილიდანაც წაშლის.",
  "Custom": "დამატებითი",
  "Reminders": "შეხსენებები",
  "Filter by user": "მომხმარებლით გაფილტვრა",
  "Direct / General": "პირდაპირი / ზოგადი",
  "No reminders for today.": "დღეისთვის შეხსენებები არ არის.",
  "No active orders are currently registered.": "ამჟამად აქტიური შეკვეთები არ არის რეგისტრირებული.",
  "All Vehicles": "ყველა მანქანა",
  "Loading...": "იტვირთება...",
  "Loading": "იტვირთება...",
  "Loading data...": "მონაცემები იტვირთება...",
  "Loading more...": "მეტი მონაცემების ჩატვირთვა...",
  "Loading more": "მეტი მონაცემების ჩატვირთვა...",
  "Show more": "მეტის ნახვა",
  "Load more reminders": "მეტის ჩატვირთვა",
  "All reminders loaded": "ყველა შეხსენება ნაჩვენებია",
  "Loading data": "მონაცემები იტვირთება...",
  "No supplier data matches current search criteria.": "მომწოდებლის მონაცემები მიმდინარე ძიების პარამეტრებით არ მოიძებნა.",
  "No supplier data matches current search criteria": "მომწოდებლის მონაცემები მიმდინარე ძიების პარამეტრებით არ მოიძებნა.",
  "No supplier data matches current": "მომწოდებლის მონაცემები მიმდინარე ძიების პარამეტრებით არ მოიძებნა.",
  "No supplier data found": "მომწოდებლის მონაცემები არ მოიძებნა.",
  "No records found": "ჩანაწერები არ მოიძებნა.",
  "No results found": "შედეგები არ მოიძებნა.",
  "No data found": "მონაცემები არ მოიძებნა.",
  "Page": "გვერდი",
  "Administrative Warning": "ადმინისტრაციული გაფრთხილება",
  "Cannot delete admin user": "ადმინისტრატორის როლის მქონე მომხმარებლის წაშლა შეუძლია მხოლოდ ადმინისტრატორს.",
  "Cannot delete user with admin role": "ადმინისტრატორის როლის მქონე მომხმარებლის წაშლა შეუძლია მხოლოდ ადმინისტრატორს.",
  "Admin user cannot be deleted": "ადმინისტრატორის როლის მქონე მომხმარებლის წაშლა შეუძლია მხოლოდ ადმინისტრატორს.",
  "Only admins can delete admin users": "ადმინისტრატორის როლის მქონე მომხმარებლის წაშლა შეუძლია მხოლოდ ადმინისტრატორს.",
  "Restore Deleted Vehicle": "წაშლილი ავტომობილის აღდგენა",
  "Recover Deleted Vehicle": "წაშლილი ავტომობილის აღდგენა",
  "Vehicle with this license plate was deleted in the past. Do you want to recover it?": "ავტომობილი ამ სახელმწიფო ნომრით წარსულში წაშლილი იყო. გსურთ მისი აღდგენა?",
  "Yes, Recover": "დიახ, აღდგენა",
  "Recover": "აღდგენა"
};

export function t(key: string): string {
  if (!key) return '';
  const trimmed = key.trim();
  
  // If the key already contains Georgian characters, do not double-translate
  if (/[\u10A0-\u10FF]/.test(trimmed)) {
    return trimmed;
  }
  
  // Stripping trailing asterisks/colons for matching but keeping them in output
  const hasAsterisk = trimmed.endsWith('*');
  const hasColon = trimmed.endsWith(':');
  
  let lookupKey = trimmed;
  if (hasAsterisk) {
    lookupKey = trimmed.slice(0, -1).trim();
  } else if (hasColon) {
    lookupKey = trimmed.slice(0, -1).trim();
  }

  const translated = GEORGIAN_DICTIONARY[lookupKey] || GEORGIAN_DICTIONARY[trimmed];
  if (translated) {
    let suffix = '';
    if (hasAsterisk && !translated.endsWith('*')) suffix += ' *';
    if (hasColon && !translated.endsWith(':')) suffix += ':';
    return translated + suffix;
  }

  // Fallback to dictionary
  return GEORGIAN_DICTIONARY[key] || key;
}

const CONTACT_POSITION_LABELS: Record<string, string> = {
  director: 'დირექტორი',
  manager: 'მენეჯერი',
  object_number: 'ობიექტის ნომერი',
  'object number': 'ობიექტის ნომერი',
  accountant: 'ბუღალტერი',
  cook: 'მზარეული',
  other: 'სხვა',
  operator: 'ოპერატორი',
  driver: 'მძღოლი',
  assistant: 'დამხმარე',
  driver_assistant: 'მძღოლის დამხმარე',
  warehouse_manager: 'საწყობის მენეჯერი',
  purchasing_head: 'შესყიდვების ჯგუფის ხელმძღვანელი',
};

export function translateContactPosition(position?: string | null): string {
  if (!position) return '';
  const trimmed = String(position).trim();
  if (!trimmed) return '';
  if (/[\u10A0-\u10FF]/.test(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  if (CONTACT_POSITION_LABELS[lower]) {
    return CONTACT_POSITION_LABELS[lower];
  }
  const translated = t(trimmed);
  if (translated !== trimmed) return translated;
  const spaced = trimmed.replace(/_/g, ' ');
  const translatedSpaced = t(spaced);
  return translatedSpaced !== spaced ? translatedSpaced : spaced;
}

export function formatDate(dateString: string | Date | undefined | null): string {
  if (!dateString) return '-';
  let d: Date;
  if (typeof dateString === 'string' && !dateString.includes('Z') && !dateString.includes('+') && !/-\d\d:\d\d$/.test(dateString)) {
    if (dateString.includes('T')) {
      const [datePart] = dateString.split('T');
      const [y, m, day] = datePart.split('-').map(Number);
      d = new Date(y, (m || 1) - 1, day || 1);
    } else {
      const [y, m, day] = dateString.split('-').map(Number);
      d = new Date(y, (m || 1) - 1, day || 1);
    }
  } else {
    d = new Date(dateString);
  }
  if (isNaN(d.getTime())) return '-';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatDateTime(dateString: string | Date | undefined | null): string {
  if (!dateString) return '-';
  let d: Date;
  if (typeof dateString === 'string' && !dateString.includes('Z') && !dateString.includes('+') && !/-\d\d:\d\d$/.test(dateString)) {
    if (dateString.includes('T')) {
      const [datePart, timePart] = dateString.split('T');
      const [y, m, day] = datePart.split('-').map(Number);
      const [h, min] = (timePart || '00:00').split(':').map(Number);
      d = new Date(y, (m || 1) - 1, day || 1, h || 0, min || 0);
    } else {
      const [y, m, day] = dateString.split('-').map(Number);
      d = new Date(y, (m || 1) - 1, day || 1, 0, 0);
    }
  } else {
    d = new Date(dateString);
  }
  if (isNaN(d.getTime())) return '-';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} - ${hours}:${minutes}`;
}

export function formatOrderCompletionTime(dateString: string | Date | undefined | null): string {
  if (!dateString) return '-';

  if (typeof dateString === 'string') {
    const trimmed = dateString.trim();
    if (!trimmed) return '-';

    // If string has date only, or time component is all zeros (e.g. 2026-09-17 00:00:00+00, 2026-09-17T00:00:00.000Z, 2026-09-17)
    const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]00:00(?:[:.]00(?:[.]\d+)?)?(?:\+00(?::00)?|Z|[+-]\d{2}(?::\d{2})?)?)?$/);
    if (dateOnlyMatch) {
      const year = dateOnlyMatch[1];
      const month = dateOnlyMatch[2].padStart(2, '0');
      const day = dateOnlyMatch[3].padStart(2, '0');
      return `${day}/${month}/${year}`;
    }

    const ddMmMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (ddMmMatch) {
      const day = ddMmMatch[1].padStart(2, '0');
      const month = ddMmMatch[2].padStart(2, '0');
      const year = ddMmMatch[3];
      return `${day}/${month}/${year}`;
    }
  }

  return formatDateTime(dateString);
}
