GEM AUTOMATIC ORGANIZATION DISCOVERY PATCH

What this patch does
- Adds a no-paid-API discovery module using Wikipedia's public MediaWiki API.
- Adds a best-effort DCI Archive link scan.
- Adds a best-effort scan of public Music for All result pages for BOA schools.
- Adds a Discover organizations button to the Data Manager.
- Makes the historical sync run discovery before querying the organizations table.
- Stores discovered organizations in the existing organizations table with status='discovered'.

Install
1. Download and extract this ZIP.
2. Copy the folder contents into the root of your GEMrepos checkout, preserving the folder structure.
3. Open PowerShell in the GEM repository root (the folder containing server and mobile).
4. Run: node apply-gem-discovery.js
5. Review the message. The script creates .gem-discovery-backup copies of the three files it modifies.
6. Run: cd server; npm run check
7. If checks pass, commit and push the changes to GitHub. Railway should redeploy automatically.
8. Open GEM Data Manager, connect with ADMIN_API_KEY, choose DCI or BOA, and click Discover organizations. Or click Discover + start historical sync.

No new environment variables or paid services are required. Keep the existing Railway Root Directory set to /server.

Important limitations
- Discovery is best-effort, not a guaranteed exhaustive census. Wikipedia search/category coverage and public site markup can change.
- DCI Archive link discovery depends on the site's public navigation exposing organization links.
- BOA discovery currently reads the public Music for All results landing page; it is not a complete historical results parser.
- The historical sync still extracts only fields supported by the organization's Wikipedia season tables. Staff appointments are not automatically inferred by this patch.
- DCI official score-page collection remains disabled unless the required permission is obtained and the existing permission gate is deliberately enabled.
- Discovered organizations are marked 'discovered'; check names and sources before treating them as verified. The current Data Manager does not yet have a dedicated organization approval screen.

If the patcher reports that it could not find an expected code section, it stops before writing files. Do not delete the backup files until the deployment is verified.
