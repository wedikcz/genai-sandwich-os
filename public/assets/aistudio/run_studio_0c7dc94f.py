import os
import sys
import logging
import uvicorn
from core.hermes_enterprise_core import HermesEnterpriseOrchestrator


logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] [MasterSupervisor] %(message)s")
logger = logging.getLogger("StudioProMaster")


def initialize_system():
    logger.info("=========================================================")
    logger.info("  SPOUŠTÍM LOCALAI-OPS STUDIO PRO: HERMES EDITION (LEVEL 5)")
    logger.info("=========================================================")


    orchestrator = HermesEnterpriseOrchestrator()
    if orchestrator.tee.unlock("HERMES_SECURE_MASTER_KEY"):
        logger.info("[+] Hardwarová enkláva úspěšně ověřena a odemčena.")
    else:
        logger.critical("[!] Kritická chyba: Selhání zabezpečení TEE enklávy!")
        sys.exit(1)


    logger.info("[+] Inicializuji FastAPI produkční server...")
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False, workers=2, log_level="info")


if __name__ == "__main__":
    initialize_system()